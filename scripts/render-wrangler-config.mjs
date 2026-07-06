import { readFile, writeFile, readdir } from "node:fs/promises";
import path from "node:path";

// Branches that are allowed to deploy. main = production, anything else = its own stage.
const ALLOWED_BRANCHES = ["dev", "main"];

function sanitizeSegment(input) {
  return input
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/-{2,}/g, "-");
}

function assertValue(name, value) {
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
}

const rootDir = process.cwd();

// wrangler.jsonc — developer-facing config, read only to derive the app name.
const rawConfig = await readFile(path.join(rootDir, "wrangler.jsonc"), "utf8");
const userConfig = JSON.parse(
  rawConfig
    .replace(/("(?:[^"\\]|\\.)*")|\/\/[^\n]*/g, (_, str) => str ?? "")
    .replace(/("(?:[^"\\]|\\.)*")|,(?=\s*[}\]])/g, (_, str) => str ?? "")
);

// ── Locate the built server config ───────────────────────────────────────────
// `npm run build` (@cloudflare/vite-plugin) writes the worker to dist/<name>/ and
// the assets to dist/client/. The <name> folder is derived from the worker name,
// so find it by scanning dist/ for the folder that contains a wrangler.json.
const distDir = path.join(rootDir, "dist");
let buildServerDir = null;
try {
  for (const entry of await readdir(distDir, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name === "client") continue;
    try {
      await readFile(path.join(distDir, entry.name, "wrangler.json"), "utf8");
      buildServerDir = path.join(distDir, entry.name);
      break;
    } catch {
      // not the server folder — keep looking
    }
  }
} catch {
  // dist/ missing
}

if (!buildServerDir) {
  throw new Error(
    "Could not find the built worker config (dist/<name>/wrangler.json). Run `npm run build` first."
  );
}

const buildConfig = JSON.parse(
  await readFile(path.join(buildServerDir, "wrangler.json"), "utf8")
);

// Output lives next to the built worker so wrangler resolves main + assets correctly.
const outputPath = path.join(buildServerDir, "wrangler-deploy.json");

// Rebase a rootDir-relative path to be relative from the server dir.
function rebasePath(p) {
  if (!p || path.isAbsolute(p)) return p;
  return path.relative(buildServerDir, path.resolve(rootDir, p));
}

const repoName = sanitizeSegment(
  process.env.APP_NAME ??
  process.env.GITHUB_REPOSITORY?.split("/").at(-1) ??
  userConfig.name,
);

if (!repoName) throw new Error("Unable to derive a valid Worker name.");

const rawBranch = (
  process.env.BRANCH_NAME ??
  process.env.GITHUB_REF_NAME ??
  ""
).toLowerCase().trim();

if (!ALLOWED_BRANCHES.includes(rawBranch)) {
  throw new Error(
    `Branch "${rawBranch}" is not deployable. Allowed: ${ALLOWED_BRANCHES.join(", ")}.\n` +
    `Set BRANCH_NAME=dev or BRANCH_NAME=main.`,
  );
}

const isProd = rawBranch === "main";
const appName = isProd ? repoName : `${repoName}-${rawBranch}`;

const rootDomain = process.env.ROOT_DOMAIN?.trim().replace(/^\.+|\.+$/g, "");
assertValue("ROOT_DOMAIN", rootDomain);

const appHostname = `${appName}.${rootDomain}`;

// Write outputs immediately — before any CF API calls that could fail — so
// app_name / app_hostname / config_path are always available downstream.
if (process.env.GITHUB_OUTPUT) {
  await writeFile(
    process.env.GITHUB_OUTPUT,
    `app_name=${appName}\n` +
    `app_hostname=${appHostname}\n` +
    `branch=${rawBranch}\n` +
    `config_path=${path.relative(rootDir, outputPath)}\n`,
    { flag: "a" },
  );
}

console.log(`Worker name  : ${appName}`);
console.log(`Hostname     : ${appHostname}`);
console.log(`Branch       : ${rawBranch}`);

// Start from the vite-generated config — preserves main, assets, compatibility
// settings, all relative to the server dir — and just override the name.
const renderedConfig = { ...buildConfig, name: appName };

// Routes are managed by domain.yml via the Workers Domains API.
delete renderedConfig.routes;

// ── Cloudflare resource bindings (driven by app.config.json) ─────────────────

let features = {};
try {
  const raw = await readFile(path.join(rootDir, "app.config.json"), "utf8");
  features = JSON.parse(raw).features ?? {};
} catch {
  // app.config.json absent — all features off
}

// Resources are CREATED by the provision-*.yml workflows (run earlier in the
// pipeline). This script only LOOKS THEM UP and wires the bindings — it never
// creates anything. D1/KV need an API lookup to fetch their id; R2/Queues only
// need the name, so no API call is required for them.
const needsLookup = features.d1 || features.kv;

if (needsLookup) {
  const apiToken = process.env.CLOUDFLARE_API_TOKEN;
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
  if (!apiToken || !accountId) {
    throw new Error(
      "CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID are required when d1 or kv features are enabled.",
    );
  }

  const cfGet = (url) =>
    fetch(url, { headers: { Authorization: `Bearer ${apiToken}` } }).then((r) => r.json());

  // ── D1 ──────────────────────────────────────────────────────────────────────
  if (features.d1) {
    const listData = await cfGet(
      `https://api.cloudflare.com/client/v4/accounts/${accountId}/d1/database?name=${appName}`,
    );
    if (!listData.success) {
      throw new Error(`CF API error listing D1: ${JSON.stringify(listData.errors)}`);
    }

    const db = listData.result?.find((d) => d.name === appName);
    if (!db) {
      throw new Error(
        `D1 database "${appName}" not found. Run the "Provision D1" workflow first.`,
      );
    }
    console.log(`D1 database  : ${db.name} (${db.uuid})`);

    renderedConfig.d1_databases = [
      {
        binding: "DB",
        database_name: db.name,
        database_id: db.uuid,
        migrations_dir: rebasePath("migrations"),
      },
    ];
  }

  // ── KV ──────────────────────────────────────────────────────────────────────
  if (features.kv) {
    let kv = null;
    let cursor = "";
    do {
      const url = `https://api.cloudflare.com/client/v4/accounts/${accountId}/storage/kv/namespaces?per_page=100${cursor ? `&cursor=${cursor}` : ""}`;
      const data = await cfGet(url);
      if (!data.success) {
        throw new Error(`CF API error listing KV: ${JSON.stringify(data.errors)}`);
      }
      kv = data.result?.find((ns) => ns.title === appName) ?? null;
      cursor = kv ? "" : (data.result_info?.cursor ?? "");
    } while (!kv && cursor);

    if (!kv) {
      throw new Error(
        `KV namespace "${appName}" not found. Run the "Provision KV" workflow first.`,
      );
    }
    console.log(`KV namespace : ${kv.title} (${kv.id})`);

    renderedConfig.kv_namespaces = [{ binding: "KV", id: kv.id }];
  }
}

// ── R2 — binding only needs the bucket name, no API lookup required ──────────
if (features.r2) {
  console.log(`R2 bucket    : ${appName}`);
  renderedConfig.r2_buckets = [{ binding: "BUCKET", bucket_name: appName }];
}

// ── Queues — binding only needs the queue name, no API lookup required ───────
if (features.queues) {
  console.log(`Queue        : ${appName}`);
  renderedConfig.queues = {
    ...renderedConfig.queues,
    producers: [{ binding: "QUEUE", queue: appName }],
  };
}

await writeFile(outputPath, `${JSON.stringify(renderedConfig, null, 2)}\n`);
console.log(`Config output: ${outputPath}`);
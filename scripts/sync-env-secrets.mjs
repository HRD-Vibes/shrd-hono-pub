import { readFileSync, writeFileSync } from "node:fs";

const raw = readFileSync(".env", "utf8").trim();

let secrets;

if (raw.startsWith("{")) {
  secrets = JSON.parse(raw);
} else {
  secrets = {};
  for (const line of raw.split("\n")) {
    const t = line.trim();
    if (!t || t.startsWith("#")) continue;
    const eqIdx = t.indexOf("=");
    const colonIdx = t.indexOf(":");
    let sep = -1;
    if (eqIdx > 0 && colonIdx > 0) sep = Math.min(eqIdx, colonIdx);
    else if (eqIdx > 0) sep = eqIdx;
    else if (colonIdx > 0) sep = colonIdx;
    if (sep > 0) secrets[t.slice(0, sep)] = t.slice(sep + 1);
  }
}

writeFileSync(".secrets.json", JSON.stringify(secrets));
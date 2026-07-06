# Hono Template — Cloudflare Workers

## Getting started

```txt
npm install
npm run dev
```

## Deploy

```txt
npm run deploy
```

## Project structure

```
src/
  index.tsx        # App entry point, route mounting
  routes/
    items.ts       # Sample resource router (copy to add new resources)
```

## Adding a resource

1. Copy `src/routes/items.ts` and rename it
2. Mount it in `src/index.tsx`:

```ts
import { myResource } from './routes/my-resource'

app.route('/my-resource', myResource)
```

## Cloudflare bindings (KV, D1, etc.)

Generate types after updating `wrangler.jsonc`:

```txt
npm run cf-typegen
```

Pass bindings when instantiating Hono:

```ts
const app = new Hono<{ Bindings: CloudflareBindings }>()
```

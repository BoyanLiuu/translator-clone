# Translator Clone — project rules

Workspace-wide rules (stack defaults, commit format, the git permission rule)
live one directory up and are not repeated here. This file holds only what is
specific to this app.

## What this app is

Type in one language and read it in another as you type. No sign-in, no
server-side database, no Server Actions, and one endpoint:
`POST /api/translate`. Everything the app remembers lives in the browser. The
architecture document, the build plan and the UX deliverables are kept outside
this repository and are unpublished — refer to them by name, never by path.

The default stack's data and auth layers do not apply here: there is no Prisma,
no Supabase, no Clerk and no connection string.

## Rules this project adds

- **`src/components/ui/` is shadcn/ui as installed.** Do not restyle it, and do
  not edit the generated theme in `src/app/globals.css`. The prototypes decide
  what each screen contains and which states exist; shadcn decides what
  everything looks like. The built app does not look like the renders, and that
  is the decision, not a defect.
- **`src/lib/translate/contract.ts` is the wire contract, and it was final in
  M0.** Changing a request or response shape means changing both sides and
  bumping the persisted query cache's `buster`. Prefer not changing it.
- **`src/lib/translate/service.ts` is the only module that picks a provider, and
  it fails closed.** An unknown or missing `TRANSLATE_PROVIDER` answers
  `service`. Never add a fallback to `mock`: a deploy serving invented
  translations is the one failure a customer cannot detect.
- **The mock provider gets no fake-failure switch.** Stub `fetch` in a component
  test to reach an error state. Shipped code never learns how to fail on
  purpose.
- **Never use 429 for one of this app's own errors.** It belongs to the Vercel
  Firewall's rate-limit rule, and the client reads it from the status alone
  without parsing the body.
- **The translator renders in the browser only**, through
  `src/components/translator-loader.tsx`. Anything that reads `localStorage` or
  IndexedDB goes below that boundary, never above it.
- **Parse every boundary with Zod**, not a cast: the request body, the provider's
  response, the endpoint's response on the client, and every record read back
  out of browser storage.
- **Text direction is per pane, from the pane's language** — never on `<html>`
  or `<body>`.
- **`pnpm check` is the gate** — typecheck, lint, format check, unit tests and a
  production build.
- **Every unit test names the bug it catches.** A test that only restates the
  implementation gets deleted rather than kept for the count.
- **`pnpm dev` serves on `localhost:3038`**, so it does not collide with the
  other apps in this workspace.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

# Nightshift Event Face Attendance

An on-device event door console that matches live camera faces against an attendee photo folder and exports confirmed check-ins to Excel.

## Run & Operate

- `pnpm --filter @workspace/api-server run dev` — run the API server (port 5000)
- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run build` — typecheck + build all packages
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas from the OpenAPI spec
- `pnpm --filter @workspace/db run push` — push DB schema changes (dev only)

## Stack

- pnpm workspaces, Node.js 24, TypeScript 5.9
- API: Express 5
- DB: PostgreSQL + Drizzle ORM
- Validation: Zod (`zod/v4`), `drizzle-zod`
- API codegen: Orval (from OpenAPI spec)
- Build: esbuild (CJS bundle)

## Where things live

- `artifacts/event-face-attendance/` — the deployable single-page attendance console
- `artifacts/event-face-attendance/src/App.tsx` — camera flow, local face indexing/matching, attendance state, and workbook export
- `artifacts/event-face-attendance/src/index.css` — Nightshift visual language and responsive layout
- `lib/api-spec/openapi.yaml` — shared API contract for the workspace API server (not used by the local-first attendance flow)

## Architecture decisions

- Face embeddings and camera matching run in the browser; attendee photos and the live stream are not uploaded by the app.
- The attendance log uses browser storage for the first build, with a local Excel workbook export for event operators.
- The browser face runtime uses the CPU backend explicitly so it works in preview and on laptops without WebGL.

## Product

- Operators load a folder of attendee reference photos and the app infers attendee names from filenames.
- The app indexes detectable faces, opens a camera checkpoint, matches live faces against the local reference library, prevents duplicate check-ins, and records timestamps/confidence.
- Operators can search, remove, clear, and export the session attendance log as an `.xlsx` workbook.

## User preferences

_Populate as you build — explicit user instructions worth remembering across sessions._

## Gotchas

- A first load fetches browser face-model weights from the configured CDN; the camera should be opened only after the runtime and reference indexing show ready.
- Use one clear face per attendee photo and a consistent filename such as `First_Last.jpg` for reliable matching and names.

## Pointers

- See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details

# Repository Instructions

Before planning or implementing substantial changes, read HANDOFF.md. Treat it as the product and architecture handoff, but verify claims against the current source when behavior may have changed.

## Commands

- Install: `npm install` and `npm --prefix functions install`.
- Development: `npm run dev` (verified through the configured Vite command).
- Type-check: `npx tsc -b` (verified passing on the current working tree).
- Build: `npm run build` (its `tsc -b` and Vite build stages were verified passing).
- Production preview: `npm run preview` (serves the configured Vite build output).
- Functions syntax: `node --check functions/index.js` (verified passing).
- Lint: no lint script or configuration exists. Do not claim or invent a lint command.
- Test: no test script, framework, or test files exist. Do not claim or invent a test command.
- Emulators: `npm run emulators` exists, but the frontend currently lacks emulator connection wiring. Do not assume this isolates Firebase calls from production.

## Working Rules

- Never expose private Firebase files, permanent private download URLs, credentials, environment values, owner identity values, or managed-user data.
- Never weaken Firestore or Storage rules to make a feature work. Repair the data, function, or authorization contract and add rule tests.
- Preserve unrelated user changes. The working tree may be dirty and may contain the only current implementation of a feature.
- Do not deploy, alter production Firebase data, or run destructive Git/file commands without an explicit user request and a reviewed target.
- Keep owner/admin authorization enforced by rules and Functions, not frontend visibility alone.
- Treat `VITE_` values as public build-time configuration, never secrets or backend authority.
- For major rebuilds or architectural changes, create and maintain an execution plan covering data contracts, security rules, migration, implementation, validation, and rollback.
- Use Firebase emulators with explicit client wiring and synthetic fixtures before testing writes, private access, passcodes, user management, uploads, deletes, or downloads.
- Keep detailed product, data-model, journey, security, migration, and acceptance documentation in `HANDOFF.md`, not this file.

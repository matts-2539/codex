# Repository Instructions

Before planning or implementing substantial changes, read HANDOFF.md. Treat it as the product and architecture handoff, but verify claims against the current source when behavior may have changed.

## Commands

- Install: `npm install` and `npm --prefix functions install`.
- Development: `npm run dev` (verified through the configured Vite command).
- Type-check: `npm run typecheck`.
- Lint: `npm run lint`.
- Unit/component tests: `npm test`.
- Functions tests: `npm run test:functions`.
- Callable emulator integration: `npm run test:functions:emulator` (always uses `demo-gallery-v2`).
- Script syntax/help tests: `npm run test:scripts`.
- Firestore/Storage authorization matrix: `npm run test:rules` (requires Java 21 and always uses `demo-gallery-v2`).
- Build: `npm run build`.
- Production preview: `npm run preview` (serves the configured Vite build output).
- Functions syntax: `node --check functions/index.js` (verified passing).
- Emulators: `npm run emulators`; use the checked-in demo values from `.env.example` and keep `VITE_USE_FIREBASE_EMULATORS=true`.
- Migration: `node scripts/migrate-gallery-v2.mjs --help`; dry-run is the default and apply requires exact project confirmation.

## Working Rules

- Never expose private Firebase files, permanent private download URLs, credentials, environment values, owner identity values, or managed-user data.
- Never weaken Firestore or Storage rules to make a feature work. Repair the data, function, or authorization contract and add rule tests.
- Preserve unrelated user changes. The working tree may be dirty and may contain the only current implementation of a feature.
- Do not deploy, alter production Firebase data, or run destructive Git/file commands without an explicit user request and a reviewed target.
- Keep owner/admin authorization enforced by rules and Functions, not frontend visibility alone.
- Treat `VITE_` values as public build-time configuration, never secrets or backend authority.
- For major rebuilds or architectural changes, create and maintain an execution plan covering data contracts, security rules, migration, implementation, validation, and rollback.
- Use Firebase emulators with explicit client wiring and synthetic fixtures before testing writes, private access, passcodes, user management, uploads, deletes, or downloads.
- Never change the rules-test project from the literal synthetic ID `demo-gallery-v2`.
- Keep detailed product, data-model, journey, security, migration, and acceptance documentation in `HANDOFF.md`, not this file.

Always Use context7 MCP if you need code documentation

Use antislop skill and DESIGN.md if you want generate UI

## Tech Stack

- Canonical stack reference: `TECH_STACK.md`.
- Frontend and API gateway: Next.js 14 App Router, TypeScript 5 strict mode, Tailwind CSS 3, Bun 1.1.x.
- Frontend integrations: `@solana/web3.js`, `@solana/spl-token`, `@swig-wallet/sdk`, Solana Wallet Adapter, `@solana/actions`, and `@coral-xyz/anchor`.
- Off-chain firewall: Rust, Axum, Tokio, Tower HTTP, LiteSVM, Solana SDK 2.x, SPL Token/Memo, Serde, SHA-256, and Reqwest.
- On-chain program: Rust + Anchor 0.30.1 (`anchor-lang`, `anchor-spl`) on Solana Devnet.
- Data and realtime: Supabase PostgreSQL and Realtime with `@supabase/supabase-js`.
- External integrations: Telegram Bot API webhooks, Jupiter Price API v2, and Pyth Hermes.
- Put all React components in `src/components/` and use functional components with hooks.
- Put all HTTP gateway, webhook, Solana Actions/Blinks routes in `src/app/api/`.
- Never use inline styles. Use Tailwind utility classes or CSS variables in `src/app/globals.css`.
- Follow a mobile-first responsive approach.

Reference docs: PRD.md, APP_FLOW.md, TECH_STACK.md, FRONTEND_GUIDELINES.md, BACKEND_STRUCTURE.md, IMPLEMENTATION_PLAN.md

Read progress.txt at the start of every session. Update progress.txt after completing any feature. Review lessons.md at session start. Update it after every correction.


<!-- antislop:start -->
## antislop
For UI, copy, people, mobile layout, or code comments work, read these installed skill files directly (use these paths even if a same-named global skill exists):
- Core filter, always on: `antislop`: `.agents/skills/antislop/SKILL.md`
- UI / visual: `antislop-ui`: `.agents/skills/antislop-ui/SKILL.md`
- Copy & text: `antislop-copywriting`: `.agents/skills/antislop-copywriting/SKILL.md`
- People: `antislop-human`: `.agents/skills/antislop-human/SKILL.md`
- Mobile / responsive: `antislop-layoutmobile`: `.agents/skills/antislop-layoutmobile/SKILL.md`
- Code comments: `antislop-code`: `.agents/skills/antislop-code/SKILL.md`
Before starting, follow the core's "Two Usage Modes" section in strict order: explicit session instruction first, then global preference, then ask. A session instruction always wins. For a resolved mode, say `antislop active: <mode> (session override).` or `antislop active: <mode> (global preference).` once before presenting findings or making edits, using the actual mode and source. Acknowledging the user's request without naming the source does not replace this notice.
Only an explicit choice of antislop during or after selects a session mode. A request to review, audit, or avoid file edits does not select a mode; read the global preference in that case. Another skill's mode does not select antislop's mode.
If the mode is unresolved, ask during/after and end the response; wait for the answer before any UI review, planning, or concept. For read-only tasks, put the active-mode notice only at the start of the final answer, never in progress messages. For editing tasks, announce before the first edit and omit it from the final answer.
To update antislop later: `npx antislop-ai --update`, or run `npx antislop-ai` and pick Overwrite them.
<!-- antislop:end -->

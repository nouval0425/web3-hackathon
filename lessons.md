# SpendGuard Lessons & Architectural Decisions Log

## [2026-11-28] Canonical Rules & Corrections
1. **No Inline Styles, Bun Package Manager & Component Discipline (`note.md`)**:
   - Use **Bun** (`bun install`, `bun add`, `bun run dev`, `bun run build`, `bunx`) as the canonical JavaScript/TypeScript package manager and script runner instead of `npm`.
   - All React components must reside in `src/components/` as functional components with hooks.
   - All HTTP/Webhook/Blinks endpoints must reside in `src/app/api/`.
   - Inline styles (`style={{ ... }}`) are strictly prohibited; always use Tailwind CSS utility classes and CSS variables.
2. **Multi-Account Corporate Accounting & Internal Control**:
   - Global Shared Treasury Vault PDA holds organization liquidity (`1010` USDC, `1020` SOL), while each AI Agent (`spendguard-agent-01`) has its own `AgentPolicy` PDA, `cost_center` (`CC-ENG`), and `allowed_gl_codes` (`['6110','6120','6130','6199']`).
   - If an agent attempts to pay a whitelisted vendor whose `default_gl_code` is not in the agent's `allowed_gl_codes` (e.g., `6140 - Marketing`), the firewall intercepts it as `SOFT_BLOCK: UNAUTHORIZED_GL_CODE`.
   - If an agent attempts to pay an unknown vendor, the firewall intercepts it as `SOFT_BLOCK: UNWHITELISTED_VENDOR`. Choosing `Approve Once` automatically assigns fallback account `6199 - Uncategorized Operational Expense (CC-GEN)` without adding the vendor to the permanent whitelist.
3. **Two-Stage Accounting (Off-GL Commitment -> Posted General Ledger & Single Functional Currency)**:
   - `SOFT_BLOCK` items are tracked in the Pre-Approval Subledger (`transactions_ledger`) as Unapproved Vouchers / Off-GL Commitments with tag `2010 - Pending Agent Disbursements (Clearing)` (functioning strictly as an Off-GL Encumbrance Tag, not a balance-sheet liability) and accumulated in the Top Bar `Pending Commitments ($X)` metric. They must never pollute the final `general_ledger` table or CSV exports.
   - Only on-chain settled (`APPROVED` / `confirmed`) transactions post a 2-row Double-Entry journal in a single functional currency (USDC/USD): `DEBIT` Expense (`6110-6199`) + `Cost_Center` / `CREDIT` `1010 - Solana Treasury Vault (USDC)`.
   - Actual Solana network gas fee (`meta.fee / 1e9`) is stored in `gas_fee_sol NUMERIC(18, 9) NULL` on `transactions_ledger` (and preserved as audit metadata without mixing SOL into `Debit_USDC`/`Credit_USDC`). Accounts `6150` and `1020` remain in Master CoA for Top Bar SOL balance monitoring and Phase 2 Production Accounting (FIFO/WAC cost-basis disposal engine).
4. **Antislop R-37 & Design Direction**:
   - Never assume or apply generic PRD palettes when the user has their own `DESIGN.md`. Until `DESIGN.md` is supplied, keep `FRONTEND_GUIDELINES.md` explicitly marked as *draft without direction* with honest default dials (`ENERGY 1 / RHYTHM 1 / MOTION 1`).

## [2026-11-29] Phase 1 Database Integration

- Phase 4 must write both general-ledger rows in one database transaction. The deferred balance constraint checks for one debit and one credit with equal USDC amounts at commit. The ledger references the approved transaction's journal ID and signature.
- Realtime publication membership enables replication. Browser delivery also requires authenticated grants and row-level read policies. Phase 1 reserves database access for the service role until dashboard authorization is in place.

## [2026-11-29] On-Chain Signing and Gateway Integration

- The gateway signs with the agent session key after verifying the firewall's signature, the full instruction payload, the configured program and accounts, and the payer. The Rust firewall holds the co-signer key. Give each service file access only to its own private key on deployment.
- Persist the dispatch before broadcasting and use the same signed message for retries. A wallet approval uses the CFO as fee payer and carries the voucher expiry in the guarded instruction.
- Keep the full Devnet genesis hash for RPC validation. Solana Actions identifies the same cluster with the shorter CAIP-2 reference.
- The Windows host build uses Solana's modular 2.x signing and transaction crates. The umbrella SDK enabled hardware precompile dependencies that required an extra OpenSSL installation.
- Use native PostgreSQL to smoke-test the gateway's pooled transactions. The single-connection PGlite socket harness returned inconsistent results when the gateway used multiple connections.


## [2026-11-29] Phase 5 & 6 UI Accessibility & Browser Verification

- Modern Chrome compiles HTML `<input pattern="...">` with the Unicode sets `/v` flag; escape literal hyphens inside character classes (use `CC-[A-Z0-9\-]{1,13}`, not `CC-[A-Z0-9-]{1,13}`) to avoid runtime console SyntaxErrors.
- Interactive control borders (`button`, `input`, `select`) must meet WCAG 1.4.11 non-text contrast (>= 3.0:1 against adjacent surface); soft hairline dividers (`#D6D9D5`) are only suitable for non-interactive separators, while interactive controls use `#6E7570` (4.73:1 on white).
- Keep visible button text aligned with its accessible name instead of overriding with a mismatched `aria-label` (WCAG 2.5.3 Label in Name).
- Always ship `src/app/icon.svg` in Next.js App Router so browser `/favicon.ico` requests do not trigger 404 console errors during verification.
- Phantom browser extension blocks `signMessage()` requests whose payload starts with a Sign-In With Solana (SIWS) header (`"<domain> wants you to sign in with your Solana account:"`) with `"The app's signature request cannot be shown due to invalid formatting"`. Pass the injected `window.phantom.solana` provider (which exposes native `signIn()`) to `supabase.auth.signInWithWeb3({ chain: "solana" })` so Supabase calls Phantom's native SIWS dialog instead of `signMessage()`.
- PostgreSQL `TEXT[]` columns read through `postgres.js` with `prepare: false` over Supavisor transaction pooler can arrive as raw array literal strings (`"{6110,6120,6130,6199}"`) instead of JS arrays. Always normalize `allowed_gl_codes` via `normalizeGlCodes()` at both the server boundary (`snapshot()`, `getPolicy()`) and defensively in UI consumers.
- Phantom automatically injects `ComputeBudget` (priority fees) and optional Lighthouse guard instructions during `signTransaction()`, so raw `serializeMessage()` equality fails on Phantom-signed transactions. Verify wallet-signed transactions by checking signature validity, fee payer, and exact 1-to-1 equality on all non-ComputeBudget/Lighthouse instructions (`matchesWalletSignedTransaction`).
- Solana's binary `Message` format promotes account `isWritable` / `isSigner` flags across all instructions in a transaction. When comparing a deserialized signed transaction (`Transaction.from`) against a freshly built `Transaction`, round-trip the expected transaction through `Transaction.from(expected.serialize({ requireAllSignatures: false, verifySignatures: false }))` first so writability flags match.
- Live Solana Devnet `simulateTransaction` with `innerInstructions: true` returns SPL Token CPI instructions in `jsonParsed` format (`programId`, `parsed.type = "transferChecked"`, `parsed.info.{source,mint,destination,tokenAmount}`), not compiled `programIdIndex`/`accounts`/`data`. `simulator.rs` must validate both `jsonParsed` and compiled CPI shapes so legitimate transfers are not flagged as `MALICIOUS_CPI`.

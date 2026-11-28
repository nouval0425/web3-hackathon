# SpendGuard: Technology Stack & Engineering Rules (TECH_STACK)

## 1. Aturan Arsitektur Wajib (`note.md` Compliance)
1. **Core Tech Stack**: **Rust**, **Next.js 14 (App Router)**, **TypeScript (Strict Mode)**, **Tailwind CSS**, **Supabase (PostgreSQL + Realtime)**.
2. **Struktur Komponen Frontend**:
   - Semua komponen React wajib ditempatkan di dalam `src/components/`.
   - Hanya gunakan *functional components* dengan React Hooks (`useState`, `useEffect`, `useCallback`, `useMemo`, custom hooks).
3. **Struktur API Routes**:
   - Semua route HTTP gateway frontend, webhook Telegram, dan endpoint Solana Actions/Blinks wajib berada di dalam `src/app/api/`.
4. **Styling & Responsivitas**:
   - **Dilarang keras menggunakan inline styles (`style={{ ... }}`)**. Seluruh styling wajib menggunakan utility classes **Tailwind CSS** (atau CSS variables di `src/app/globals.css`).
   - Wajib menerapkan pendekatan **Mobile-First Responsive** sesuai standar `antislop-layoutmobile` dan `antislop-human`.
5. **Dokumentasi & Memori Sesi**:
   - Gunakan **Context7 MCP** saat membutuhkan dokumentasi library terbaru.
   - Baca `progress.txt` dan `lessons.md` di awal setiap sesi; perbarui `progress.txt` setiap selesai fitur dan `lessons.md` setiap ada koreksi.

---

## 2. Rincian Stack Berdasarkan Lapisan

### 2.1 Lapisan Frontend & API Gateway (`Next.js 14` + `TypeScript`)
| Kategori | Teknologi / Paket | Versi / Target | Peran Spesifik di SpendGuard |
| :--- | :--- | :--- | :--- |
| **Framework Utama** | `next` (App Router) | `14.2.x` | Single-Screen Command Center UI (`src/app/page.tsx`) & REST/Blinks API Gateway (`src/app/api/...`). |
| **Runtime & Package Manager** | `bun` | `^1.1.x` | Package manager & script runner utama (`bun install`, `bun run dev`, `bun run build`, `bun test`). Menggantikan `npm`/`npx`. |
| **Bahasa** | `typescript` | `^5.4.x` | Strict typing untuk payload Firewall, SPL Memo JSON, Chart of Accounts, dan Double-Entry Ledger. |
| **Styling** | `tailwindcss`, `postcss`, `autoprefixer` | `^3.4.x` | Styling komponen berbasis token tanpa inline style, mobile-first layout. |
| **Solana Client SDK** | `@solana/web3.js`, `@solana/spl-token` | `^1.95.x` / `@solana/kit` kompatibel | Konstruksi transaksi, pembacaan akun Vault PDA, injeksi instruksi SPL Memo (`MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr`). |
| **Smart Wallet & Session** | `@swig-wallet/sdk` (Swig Smart Wallet) | Latest stable | Pengelolaan *Role-Based Session Keys* (Signer 1) untuk `spendguard-agent-01` dan policy hooks. |
| **Solana Wallet Adapter** | `@solana/wallet-adapter-react`, `@solana/wallet-adapter-react-ui`, `@solana/wallet-adapter-wallets` | Latest stable | Autentikasi CFO (Sign-In With Solana / SIWS) dengan Phantom, Backpack, dan Solflare. |
| **Solana Actions / Blinks** | `@solana/actions` | `^1.x` | Standar respons GET/POST Solana Actions pada `/api/actions/approve/[tx_id]` & `/actions.json` untuk co-signing CFO. |
| **Anchor Client** | `@coral-xyz/anchor` | `^0.30.1` | Pemanggilan instruksi smart contract `spendguard-guard` dari TypeScript. |

### 2.2 Lapisan Off-Chain Firewall Sidecar (`Rust` + `Axum` + `LiteSVM`)
| Kategori | Crate Rust | Versi | Peran Spesifik di SpendGuard |
| :--- | :--- | :--- | :--- |
| **HTTP Server** | `axum`, `tokio`, `tower-http` | `0.7.x` / `1.x` | Layanan microservice Rust berkinerja tinggi (`services/firewall-engine/`) yang menerima request inspeksi dari Next.js API Gateway. |
| **Pre-Execution SVM** | `litesvm` | `0.6.x` | Simulasi transaksi in-memory secara instan untuk menghitung `net_balance_diff`, memeriksa pohon CPI, dan mendeteksi instruksi berbahaya sebelum co-signing. |
| **Solana SDK (Rust)** | `solana-sdk`, `solana-client`, `spl-token`, `spl-memo` | `2.x` | Deserialisasi transaksi, verifikasi instruksi SPL Memo JSON, dan pembubuhan tanda tangan **Firewall Co-Signer Key (Signer 2)**. |
| **Serialization & Crypto** | `serde`, `serde_json`, `sha2`, `bs58` | `1.x` / `0.10.x` | Perhitungan SHA-256 `intent_hash` (`ih`), validasi skema JSON Memo, dan encoding base58. |
| **HTTP Client** | `reqwest` | `0.12.x` | Komunikasi ke Supabase REST/PostgREST, Pyth Hermes / Jupiter Price API v2, dan Solana Devnet RPC. |

### 2.3 Lapisan On-Chain Smart Contract (`Rust` + `Anchor`)
| Kategori | Teknologi / Crate | Versi | Peran Spesifik di SpendGuard |
| :--- | :--- | :--- | :--- |
| **Smart Contract Framework** | `anchor-lang`, `anchor-spl` | `0.30.1` | Program on-chain `spendguard-guard` (`programs/spendguard/`) di Solana Devnet. |
| **Target Jaringan** | Solana Devnet | Default (`https://api.devnet.solana.com` / Helius Devnet RPC) | Jaringan eksekusi utama dengan dukungan Faucet USDC Devnet & SOL, dapat dialihkan ke Localnet/Mainnet via environment variable. |
| **On-Chain Accounts** | `TreasuryVault` PDA & `AgentPolicy` PDA | Anchor PDA | Global Shared Vault organisasi (`1010` USDC & `1020` SOL) + akun kebijakan per-agen (`spendguard-agent-01`) untuk Atomic Daily Cap, 2-of-2 Co-Signer verification, dan `emergency_freeze`. |

### 2.4 Database, Realtime & Integrasi Eksternal
| Kategori | Teknologi | Peran Spesifik di SpendGuard |
| :--- | :--- | :--- |
| **Database & Realtime** | **Supabase** (`@supabase/supabase-js`) | Penyimpanan PostgreSQL untuk `chart_of_accounts`, `agent_policies`, `vendor_whitelist`, `transactions_ledger` (Pre-Approval Subledger & Unapproved Vouchers dengan `gas_fee_sol`), dan `general_ledger`. Menggunakan **Supabase Realtime** (`postgres_changes`) untuk memperbarui Live Firewall Feed, Top Bar Pending Commitments, dan General Ledger secara langsung tanpa reload. |
| **Human-in-the-Loop Bot** | **Telegram Bot API** (HTTPS Webhook) | Mengirim notifikasi interaktif *Soft-Block* (\$10–\$200 / Unwhitelisted Vendor / Unauthorized GL Code) dengan Inline Keyboard (`Approve`, `Approve Once`, `Approve & Whitelist`, `Reject`, `Reject & Freeze`) + tombol URL menuju Solana Blink. |
| **Price Oracle** | **Jupiter Price API v2 / Pyth Hermes** | Konversi harga SOL/USD secara real-time untuk mengevaluasi ambang batas zona (<\$10, \$10–\$200, >\$200) dan menghitung biaya gas jaringan (`6150`) dalam ekuivalen USD. |

---

## 3. Tata Letak Direktori Proyek (Monorepo Workspace)

```text
e:\hackathon\web3-hackathon\
├── PRD.md                          # Dokumen Kebutuhan Produk Kanonis
├── APP_FLOW.md                     # Alur Aplikasi & State Machine
├── TECH_STACK.md                   # Spesifikasi Tech Stack & Aturan Teknis
├── FRONTEND_GUIDELINES.md          # Pedoman UI, Aksesibilitas & Hook DESIGN.md
├── BACKEND_STRUCTURE.md            # Skema Supabase, Kontrak Anchor & API Spec
├── IMPLEMENTATION_PLAN.md          # Rencana Eksekusi Bertahap
├── progress.txt                    # Log kemajuan sesi
├── lessons.md                      # Catatan pembelajaran & koreksi
├── Anchor.toml                     # Konfigurasi Anchor Solana Devnet
├── Cargo.toml                      # Workspace Rust (Anchor Program + Firewall Sidecar)
├── programs/
│   └── spendguard/                 # Lapis 2: On-Chain Anchor Program (spendguard-guard)
│       ├── Cargo.toml
│       └── src/
│           └── lib.rs              # TreasuryVault PDA, AgentPolicy PDA, Atomic Spend, emergency_freeze
├── services/
│   └── firewall-engine/            # Lapis 1: Off-Chain Rust Firewall Microservice (Axum + LiteSVM)
│       ├── Cargo.toml
│       └── src/
│           ├── main.rs             # Axum HTTP Server (:8081)
│           ├── simulator.rs        # LiteSVM Net Balance Diff & Malicious CPI Inspector
│           ├── rules.rs            # 3-Zone Evaluator, Velocity 5 tx/60s, Whitelist & Allowed GL Check
│           └── cosigner.rs         # 2-of-2 Co-Signer (Signer 2) & SPL Memo JSON Builder
├── supabase/
│   └── migrations/
│       └── 001_initial_schema.sql  # DDL Tabel + Seeded Master CoA, Agent 01 & Vendor Whitelist
└── src/                            # Next.js 14 App Router (TypeScript + Tailwind CSS)
    ├── app/
    │   ├── layout.tsx              # Root Layout + Solana Wallet Adapter Provider
    │   ├── page.tsx                # Single-Screen Command Center Workspace
    │   ├── globals.css             # Tailwind Directives & Base A11y Cursor/Focus Rules
    │   ├── actions.json/
    │   │   └── route.ts            # Solana Actions Routing Manifest
    │   └── api/
    │       ├── v1/
    │       │   ├── firewall/
    │       │   │   ├── execute/route.ts   # Endpoint utama pengajuan tx AI Agent
    │       │   │   └── decision/route.ts  # Endpoint Approve / Approve Once / Whitelist / Reject
    │       │   ├── agent/
    │       │   │   └── freeze/route.ts    # Endpoint Emergency Kill-Switch & Unfreeze
    │       │   ├── coa/
    │       │   │   └── route.ts           # GET Master CoA, POST Add 6xxx Account, DELETE Custom Account
    │       │   ├── ledger/
    │       │   │   └── export/route.ts    # 1-Click Export (Universal CSV, QuickBooks, Xero)
    │       │   └── faucet/
    │       │       └── route.ts           # Devnet USDC & SOL Faucet untuk Demo
    │       ├── actions/
    │       │   └── approve/
    │       │       └── [tx_id]/route.ts   # Solana Blink GET & POST Co-Signing Endpoint
    │       └── webhooks/
    │           └── telegram/route.ts      # Telegram Inline Callback Handler
    ├── components/                 # Semua komponen UI fungsional (Wajib di src/components/)
    │   ├── TopBar.tsx              # Saldo 1010/1020, Pending Commitments 2010, Agent Status, Kill-Switch
    │   ├── AgentSimulator.tsx      # 5 Preset Skenario + Custom Payload Form untuk spendguard-agent-01
    │   ├── CoaModal.tsx            # Master Chart of Accounts Viewer + Add/Delete Custom 6xxx Expense
    │   ├── FirewallFeed.tsx        # Live Evaluation Stream + Unapproved Vouchers Approval Queue
    │   ├── GeneralLedgerTable.tsx  # Tabel Double-Entry Settled Journals + Export Controls
    │   ├── TelegramConfigModal.tsx # Pengaturan Chat ID & Test Ping Telegram Bot
    │   └── WalletConnectButton.tsx # SIWS CFO Wallet Adapter Button
    └── lib/
        ├── supabase.ts             # Supabase Client & Realtime Subscriptions
        ├── solana.ts               # Solana Devnet Connection, PDA Derivations & Memo Formatter
        ├── accounting.ts           # Two-Stage Accounting & CSV/QuickBooks/Xero Formatter
        └── types.ts                # Definisi TypeScript Kanonis
```

---

## 4. Variabel Lingkungan (`env` Contract)

```env
# Solana & Anchor Configuration
NEXT_PUBLIC_SOLANA_NETWORK=devnet
NEXT_PUBLIC_SOLANA_RPC_URL=https://api.devnet.solana.com
NEXT_PUBLIC_SPENDGUARD_PROGRAM_ID=<ANCHOR_PROGRAM_PUBKEY>
NEXT_PUBLIC_USDC_MINT_ADDRESS=<DEVNET_USDC_MINT_PUBKEY>
NEXT_PUBLIC_TREASURY_VAULT_PDA=<TREASURY_VAULT_PDA_PUBKEY>

# 2-of-2 Cryptographic Keys (Server-Side / Rust Firewall Only)
FIREWALL_COSIGNER_SECRET_KEY=<BASE58_SIGNER_2_KEYPAIR>
DEMO_AGENT_01_SESSION_SECRET_KEY=<BASE58_SIGNER_1_SESSION_KEYPAIR>

# Rust Firewall Microservice
RUST_FIREWALL_ENGINE_URL=http://127.0.0.1:8081

# Supabase Configuration
NEXT_PUBLIC_SUPABASE_URL=https://<project-ref>.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=<anon-key>
SUPABASE_SERVICE_ROLE_KEY=<service-role-key>

# Telegram Human-in-the-Loop Bot
TELEGRAM_BOT_TOKEN=<bot-token>
TELEGRAM_CFO_CHAT_ID=<default-cfo-chat-id>
TELEGRAM_WEBHOOK_SECRET=<webhook-secret-token>

# App Public URL (for Solana Blinks & Telegram Callbacks)
NEXT_PUBLIC_APP_URL=http://localhost:3000
```

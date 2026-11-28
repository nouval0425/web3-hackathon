# SpendGuard: Backend Architecture, Database Schema & Smart Contract Specification (BACKEND_STRUCTURE)

## 1. Ringkasan Arsitektur Backend 3-Komponen

Backend SpendGuard terdiri atas tiga komponen yang saling terintegrasi secara deterministik:
1. **Next.js 14 API Gateway (`src/app/api/...`)**: Menangani permintaan HTTP dari Agent Simulator / SDK eksternal, menyajikan metadata & transaksi Solana Actions/Blinks (`/api/actions/approve/[tx_id]`), memproses webhook Telegram Bot (`/api/webhooks/telegram`), mengelola Master Chart of Accounts (`/api/v1/coa`), dan mengekspor jurnal akuntansi (`/api/v1/ledger/export`).
2. **Rust Firewall Service (`services/firewall-engine/`)**: Microservice berbasis **Axum + LiteSVM** yang menjalankan inspeksi pra-eksekusi Lapis 1 (simulasi `net_balance_diff`, pengecekan velocity 5 tx/60s, validasi `vendor_whitelist`, validasi `allowed_gl_codes`, serta deteksi CPI berbahaya) dan memegang kunci privat **Firewall Co-Signer (Signer 2)**.
3. **On-Chain Anchor Program (`programs/spendguard/`)**: Smart contract **`spendguard-guard`** di Solana Devnet yang mengelola **Global Shared Treasury Vault PDA**, akun **`AgentPolicy` PDA** per agen, verifikasi tanda tangan ganda **2-of-2 (Agent Session Key + Firewall Co-Signer Key)**, batas pengeluaran harian atomik (*Atomic Hard Cap*), dan pembekuan darurat (**`emergency_freeze`**).

---

## 2. Skema Database Supabase (PostgreSQL DDL & Seed Data)

File migrasi kanonis disimpan di `supabase/migrations/001_initial_schema.sql`.

### 2.1 Tabel 1: `chart_of_accounts` (Master Chart of Accounts)
Menyimpan daftar akun akuntansi korporat beserta *Cost Center* dan proteksi akun bawaan sistem.

```sql
CREATE TYPE account_type_enum AS ENUM ('ASSET', 'LIABILITY', 'EXPENSE');

CREATE TABLE chart_of_accounts (
    gl_code TEXT PRIMARY KEY CHECK (gl_code ~ '^[0-9]{4}$'),
    account_name TEXT NOT NULL,
    account_type account_type_enum NOT NULL,
    cost_center TEXT NOT NULL,
    is_system_default BOOLEAN NOT NULL DEFAULT FALSE,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Seeded Master Chart of Accounts
INSERT INTO chart_of_accounts (gl_code, account_name, account_type, cost_center, is_system_default, is_active) VALUES
('1010', 'Solana Treasury Vault (USDC)', 'ASSET', 'CC-TREASURY', TRUE, TRUE),
('1020', 'Solana Treasury Vault (SOL)', 'ASSET', 'CC-TREASURY', TRUE, TRUE),
('2010', 'Pending Agent Disbursements (Clearing)', 'LIABILITY', 'CC-CLEARING', TRUE, TRUE),
('6110', 'Cloud & Compute Infrastructure', 'EXPENSE', 'CC-ENG', TRUE, TRUE),
('6120', 'AI & LLM API Inference', 'EXPENSE', 'CC-AI', TRUE, TRUE),
('6130', 'Data Feeds & Oracles', 'EXPENSE', 'CC-DATA', TRUE, TRUE),
('6140', 'Marketing & Growth Automation', 'EXPENSE', 'CC-MKT', TRUE, TRUE),
('6150', 'Blockchain Gas & Network Fees', 'EXPENSE', 'CC-OPS', TRUE, TRUE),
('6199', 'Uncategorized Operational Expense', 'EXPENSE', 'CC-GEN', TRUE, TRUE);
```

### 2.2 Tabel 2: `agent_policies` (Konfigurasi Kartu Virtual Agen & Cost Center)
Menyimpan kebijakan firewall, batas zona, *Cost Center*, dan daftar `allowed_gl_codes` per agen.

```sql
CREATE TABLE agent_policies (
    agent_id TEXT PRIMARY KEY,
    agent_name TEXT NOT NULL,
    session_pubkey TEXT NOT NULL,
    policy_pda_pubkey TEXT NOT NULL,
    cost_center TEXT NOT NULL DEFAULT 'CC-ENG',
    allowed_gl_codes TEXT[] NOT NULL DEFAULT ARRAY['6110','6120','6130','6199'],
    auto_approve_max_usd NUMERIC(12, 6) NOT NULL DEFAULT 10.000000,
    soft_block_max_usd NUMERIC(12, 6) NOT NULL DEFAULT 200.000000,
    daily_cap_usd NUMERIC(12, 6) NOT NULL DEFAULT 1000.000000,
    daily_spent_usd NUMERIC(12, 6) NOT NULL DEFAULT 0.000000,
    max_tx_per_minute INTEGER NOT NULL DEFAULT 5,
    is_frozen BOOLEAN NOT NULL DEFAULT FALSE,
    freeze_reason TEXT,
    frozen_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Seeded Default Agent: spendguard-agent-01
INSERT INTO agent_policies (
    agent_id, agent_name, session_pubkey, policy_pda_pubkey,
    cost_center, allowed_gl_codes, auto_approve_max_usd, soft_block_max_usd,
    daily_cap_usd, max_tx_per_minute, is_frozen
) VALUES (
    'spendguard-agent-01',
    'Infra & AI Procurement Agent',
    'Agnt111111111111111111111111111111111111111',
    'Plcy111111111111111111111111111111111111111',
    'CC-ENG',
    ARRAY['6110','6120','6130','6199'],
    10.000000,
    200.000000,
    1000.000000,
    5,
    FALSE
);
```

### 2.3 Tabel 3: `vendor_whitelist` (Daftar Vendor Terdaftar & Pemetaan GL Default)
Menyimpan daftar penerima pembayaran yang diizinkan beserta pemetaan akun beban default (`default_gl_code`).

```sql
CREATE TABLE vendor_whitelist (
    vendor_address TEXT PRIMARY KEY,
    vendor_name TEXT NOT NULL,
    default_gl_code TEXT NOT NULL REFERENCES chart_of_accounts(gl_code),
    is_whitelisted BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Seeded Vendors untuk Demo & Pengujian 3-Zone Firewall
INSERT INTO vendor_whitelist (vendor_address, vendor_name, default_gl_code, is_whitelisted) VALUES
('Hlius11111111111111111111111111111111111111', 'Helius RPC Node', '6110', TRUE),
('OpnAI11111111111111111111111111111111111111', 'OpenAI Inference Gateway', '6120', TRUE),
('Pyth111111111111111111111111111111111111111', 'Pyth Data Feed', '6130', TRUE),
('Mktg111111111111111111111111111111111111111', 'GrowthAds Marketing Agency', '6140', TRUE);
-- Catatan: Alamat 'Unkn111111111111111111111111111111111111111' sengaja tidak dimasukkan ke tabel ini
-- untuk menguji skenario SOFT_BLOCK: UNWHITELISTED_VENDOR & alur Approve Once -> 6199.
```

### 2.4 Tabel 4: `transactions_ledger` (Subledger Evaluasi Firewall, Unapproved Vouchers & Inti Akuntansi)
Menyimpan seluruh permohonan transaksi dari AI Agent, hasil simulasi `LiteSVM`, status *Pre-Approval Subledger / Unapproved Voucher* (`SOFT_BLOCK` dengan *Off-GL Commitment / Encumbrance Tag* `2010`), kolom akuntansi inti (`approval_mode`, `debit_gl_code`, `debit_account_name`, `credit_gl_code`, `credit_account_name`, `cost_center`, `memo_hash`, `tx_signature`), serta metadata audit `gas_fee_sol`.

```sql
CREATE TYPE firewall_status_enum AS ENUM (
    'SIMULATING',
    'APPROVED',
    'SOFT_BLOCK',
    'HARD_BLOCK',
    'REJECTED',
    'EXPIRED'
);

CREATE TYPE firewall_zone_enum AS ENUM ('ZONE_1_AUTO', 'ZONE_2_SOFT', 'ZONE_3_HARD');
CREATE TYPE approval_mode_enum AS ENUM ('AUTO', 'MANUAL');

CREATE TABLE transactions_ledger (
    tx_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    journal_id TEXT UNIQUE, -- Diisi saat status = APPROVED (Format: JRN-YYYYMMDD-XXXX)
    agent_id TEXT NOT NULL REFERENCES agent_policies(agent_id),
    vendor_address TEXT NOT NULL,
    vendor_name TEXT NOT NULL,
    amount_usdc NUMERIC(12, 6) NOT NULL,
    cost_center TEXT NOT NULL,
    -- Kolom Akuntansi Inti (Single Functional Currency: USDC/USD)
    approval_mode approval_mode_enum NULL, -- AUTO (Zone 1) | MANUAL (Zone 2 CFO Approved) | NULL jika belum/tidak disetujui
    debit_gl_code TEXT NOT NULL REFERENCES chart_of_accounts(gl_code), -- 6110..6199 (6199 untuk Approve Once)
    debit_account_name TEXT NOT NULL,
    credit_gl_code TEXT NOT NULL DEFAULT '1010' REFERENCES chart_of_accounts(gl_code), -- 1010
    credit_account_name TEXT NOT NULL DEFAULT 'Solana Treasury Vault (USDC)',
    commitment_tag_gl_code TEXT NOT NULL DEFAULT '2010', -- Off-GL Commitment / Encumbrance Tag saat SOFT_BLOCK
    -- Metadata Audit & Kriptografi On-Chain
    intent_text TEXT NOT NULL,
    memo_hash TEXT NOT NULL, -- SHA-256 hex digest (ih, 64 chars)
    memo_payload JSONB NOT NULL, -- {"v":1,"ag":"...","vn":"...","cat":"...","ih":"..."}
    tx_signature TEXT UNIQUE, -- Signature transaksi Solana Devnet setelah confirmed
    solscan_url TEXT,
    gas_fee_sol NUMERIC(18, 9) NULL, -- Diisi otomatis dari meta.fee / 1e9 setelah Devnet confirmed; NULL jika diblokir/gagal
    -- Metadata Evaluasi Firewall
    zone firewall_zone_enum NOT NULL,
    status firewall_status_enum NOT NULL DEFAULT 'SIMULATING',
    block_reason_code TEXT, -- AMOUNT_THRESHOLD, UNWHITELISTED_VENDOR, UNAUTHORIZED_GL_CODE, EXCEEDS_HARD_CAP, VELOCITY_LIMIT, MALICIOUS_CPI, BALANCE_DIFF_MISMATCH
    simulated_balance_diff_usdc NUMERIC(12, 6) NOT NULL,
    velocity_count_60s INTEGER NOT NULL,
    cfo_decision_type TEXT, -- AUTO, APPROVE, APPROVE_ONCE, APPROVE_AND_WHITELIST, REJECT, REJECT_AND_FREEZE
    cfo_actor TEXT,
    expires_at TIMESTAMPTZ, -- NOW() + INTERVAL '600 seconds' untuk SOFT_BLOCK
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    resolved_at TIMESTAMPTZ
);

CREATE INDEX idx_tx_ledger_agent_created ON transactions_ledger(agent_id, created_at DESC);
CREATE INDEX idx_tx_ledger_status_expires ON transactions_ledger(status, expires_at);
```

### 2.5 Tabel 5 / View: `general_ledger` (Buku Besar Double-Entry Settled Only — Single Functional Currency)
Hanya menyimpan/memproyeksikan transaksi dari `transactions_ledger` yang telah **Settled On-Chain (`status = 'APPROVED'` dan `tx_signature IS NOT NULL`)**. Setiap transaksi yang settled menghasilkan tepat 2 baris jurnal berpasangan (*Double-Entry*) dalam *functional currency* tunggal (USDC):
- **Baris 1 (DEBIT)**: `debit_gl_code` (`6110`–`6199`), `debit_account_name`, `Debit_USDC = amount_usdc`, `Credit_USDC = 0.000000`.
- **Baris 2 (CREDIT)**: `credit_gl_code` (`1010`), `credit_account_name` (`Solana Treasury Vault (USDC)`), `Debit_USDC = 0.000000`, `Credit_USDC = amount_usdc`.
- Kolom `gas_fee_sol` disertakan sebagai metadata audit on-chain (`meta.fee / 1e9`) tanpa dicampur ke kolom `Debit_USDC`/`Credit_USDC`.

```sql
CREATE TYPE entry_side_enum AS ENUM ('DEBIT', 'CREDIT');

CREATE TABLE general_ledger (
    entry_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    journal_id TEXT NOT NULL, -- Format: JRN-YYYYMMDD-XXXX (1 journal_id mengikat 2 baris: Debit & Credit)
    tx_id UUID NOT NULL REFERENCES transactions_ledger(tx_id),
    timestamp TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    agent_id TEXT NOT NULL REFERENCES agent_policies(agent_id),
    cost_center TEXT NOT NULL,
    vendor_name TEXT NOT NULL,
    vendor_address TEXT NOT NULL,
    approval_mode approval_mode_enum NOT NULL, -- AUTO | MANUAL
    gl_code TEXT NOT NULL REFERENCES chart_of_accounts(gl_code),
    account_name TEXT NOT NULL,
    entry_side entry_side_enum NOT NULL,
    debit_usdc NUMERIC(12, 6) NOT NULL DEFAULT 0.000000,
    credit_usdc NUMERIC(12, 6) NOT NULL DEFAULT 0.000000,
    gas_fee_sol NUMERIC(18, 9) NULL, -- Metadata audit dari meta.fee / 1e9 (tidak dicampur ke Debit/Credit USDC)
    memo_hash TEXT NOT NULL,
    tx_signature TEXT NOT NULL,
    solscan_url TEXT NOT NULL,
    CONSTRAINT chk_positive_amounts CHECK (debit_usdc >= 0 AND credit_usdc >= 0),
    CONSTRAINT chk_one_side_nonzero CHECK (
        (entry_side = 'DEBIT' AND debit_usdc > 0 AND credit_usdc = 0) OR
        (entry_side = 'CREDIT' AND credit_usdc > 0 AND debit_usdc = 0)
    )
);

CREATE INDEX idx_gl_journal_id ON general_ledger(journal_id);
CREATE INDEX idx_gl_timestamp ON general_ledger(timestamp DESC);
```

---

## 3. Spesifikasi Lapis 2: On-Chain Anchor Program (`spendguard-guard`)

Program Anchor ditulis dalam Rust pada `programs/spendguard/src/lib.rs` dan memverifikasi bahwa setiap pengeluaran dana dari brankas wajib menyertakan tanda tangan ganda **2-of-2** (`agent_session_signer` + `firewall_cosigner`) serta mematuhi batas harian atomik.

### 3.1 Struktur Akun PDA On-Chain

1. **`TreasuryVault` PDA** (`seeds = [b"treasury_vault", authority.key().as_ref()]`):
   ```rust
   #[account]
   pub struct TreasuryVault {
       pub authority: Pubkey,          // Dompet utama CFO (Vault Authority)
       pub firewall_cosigner: Pubkey,  // Kunci publik Rust Firewall Engine (Signer 2)
       pub usdc_mint: Pubkey,          // Mint USDC Devnet
       pub usdc_token_account: Pubkey, // ATA Vault untuk menyimpan likuiditas USDC (Akun 1010)
       pub global_paused: bool,        // Global circuit breaker
       pub bump: u8,
   }
   ```

2. **`AgentPolicy` PDA** (`seeds = [b"agent_policy", treasury_vault.key().as_ref(), agent_id.as_bytes()]`):
   ```rust
   #[account]
   pub struct AgentPolicy {
       pub treasury_vault: Pubkey,     // Referensi ke TreasuryVault induk
       pub agent_id: String,           // Maks 32 byte, misal "spendguard-agent-01"
       pub session_signer: Pubkey,     // Swig Session Key milik AI Agent (Signer 1)
       pub cost_center: String,        // Maks 16 byte, misal "CC-ENG"
       pub hard_cap_per_tx_usdc: u64,  // Batas mutlak per tx dalam micro-USDC (200_000_000 = $200.00)
       pub daily_cap_usdc: u64,        // Batas harian dalam micro-USDC (1_000_000_000 = $1,000.00)
       pub daily_spent_usdc: u64,      // Akumulasi pengeluaran hari berjalan
       pub last_reset_day: i64,        // Unix day timestamp (unix_timestamp / 86400)
       pub is_frozen: bool,            // Status Kill-Switch (true = dibekukan)
       pub bump: u8,
   }
   ```

### 3.2 Instruksi Smart Contract (`spendguard-guard`)

1. **`initialize_vault(firewall_cosigner: Pubkey)`**:
   - Membuat `TreasuryVault` PDA untuk organisasi dan mengikat kunci publik `firewall_cosigner` (Signer 2).
2. **`upsert_agent_policy(agent_id, session_signer, cost_center, hard_cap_per_tx_usdc, daily_cap_usdc)`**:
   - Hanya dapat dipanggil oleh `TreasuryVault.authority` (CFO). Mendaftarkan atau memperbarui batas pengeluaran `spendguard-agent-01`.
3. **`execute_guarded_spend(amount_usdc: u64, gl_code: String, intent_hash: [u8; 32])`**:
   - **Wajib ditandatangani oleh 2 Signer**:
     1. `agent_session_signer: Signer<'info>` (harus cocok dengan `agent_policy.session_signer`).
     2. `firewall_cosigner: Signer<'info>` (harus cocok dengan `treasury_vault.firewall_cosigner`).
   - **Validasi On-Chain Atomik**:
     - Memastikan `!treasury_vault.global_paused` dan `!agent_policy.is_frozen` (Error: `SpendGuardError::AgentFrozen`).
     - Memastikan `amount_usdc <= agent_policy.hard_cap_per_tx_usdc` (Error: `SpendGuardError::ExceedsAtomicHardCap`).
     - Mereset `daily_spent_usdc = 0` jika `Clock::get()?.unix_timestamp / 86400 > agent_policy.last_reset_day`.
     - Memastikan `agent_policy.daily_spent_usdc + amount_usdc <= agent_policy.daily_cap_usdc` (Error: `SpendGuardError::ExceedsDailyCap`).
     - Menginspeksi `Instructions` sysvar dalam transaksi yang sama untuk memastikan adanya instruksi **SPL Memo** (`MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr`).
   - **Eksekusi Transfer & Event**:
     - Melakukan CPI transfer SPL Token (USDC) atau lamports (SOL) dari `TreasuryVault` ke akun penerima (`vendor_token_account`).
     - Memancarkan event Anchor `SpendSettledEvent { agent_id, vendor, amount_usdc, gl_code, intent_hash, timestamp }`.
4. **`emergency_freeze(reason: String)`**:
   - Dapat dipanggil oleh `firewall_cosigner` (otomatis saat Lapis 1 mendeteksi pelanggaran Zone 3) ATAU oleh `treasury_vault.authority` (CFO dari Dashboard/Telegram).
   - Mengubah `agent_policy.is_frozen = true` secara instan di on-chain sehingga tidak ada dana yang bisa keluar meskipun kunci sesi agen bocor.
5. **`unfreeze_agent()`**:
   - Hanya dapat dipanggil oleh `treasury_vault.authority` (CFO) untuk memulihkan status `agent_policy.is_frozen = false`.

---

## 4. Spesifikasi Lapis 1: Rust Firewall Service (`services/firewall-engine/`)

Service Rust berjalan di port `8081` menggunakan **Axum** dan **LiteSVM**.

### 4.1 Pipeline Evaluasi Pra-Eksekusi (Urutan Deterministik)

Setiap request yang masuk ke Rust Firewall dievaluasi secara berurutan melalui 6 gerbang:

```mermaid
flowchart TD
    Req["Incoming Agent Spend Request"] --> G1{"1. Agent Frozen Check (is_frozen == true?)"}
    G1 -->|Yes| RejectFrozen["Return 423 AGENT_FROZEN"]
    G1 -->|No| G2{"2. Velocity Check (> 5 tx in last 60s?)"}
    G2 -->|Yes| Z3Vel["Trigger Zone 3: HARD_BLOCK (VELOCITY_LIMIT) + emergency_freeze"]
    G2 -->|No| G3["3. LiteSVM Simulation: Check CPI & Net Balance Diff"]
    G3 --> G3Check{"Malicious CPI or Sim Diff > Claimed Amount?"}
    G3Check -->|Yes| Z3Mal["Trigger Zone 3: HARD_BLOCK (MALICIOUS_CPI / BALANCE_DIFF_MISMATCH) + emergency_freeze"]
    G3Check -->|No| G4{"4. Hard Cap Check (Amount > $200.00 or > Daily Cap?)"}
    G4 -->|Yes| Z3Cap["Trigger Zone 3: HARD_BLOCK (EXCEEDS_HARD_CAP) + emergency_freeze"]
    G4 -->|No| G5{"5. Vendor Whitelist Check (Is vendor in vendor_whitelist?)"}
    G5 -->|No| Z2Ven["Trigger Zone 2: SOFT_BLOCK (UNWHITELISTED_VENDOR, TTL 600s, Clearing 2010)"]
    G5 -->|Yes| G6{"6. Accounting GL Control (Is vendor.default_gl_code in agent.allowed_gl_codes?)"}
    G6 -->|No| Z2GL["Trigger Zone 2: SOFT_BLOCK (UNAUTHORIZED_GL_CODE, TTL 600s, Clearing 2010)"]
    G6 -->|Yes| G7{"7. Nominal Zone Check (Amount >= $10.00?)"}
    G7 -->|Yes ($10 - $200)| Z2Amt["Trigger Zone 2: SOFT_BLOCK (AMOUNT_THRESHOLD, TTL 600s, Clearing 2010)"]
    G7 -->|No (< $10.00)| Z1Auto["Trigger Zone 1: AUTO-APPROVE -> Inject SPL Memo, Co-Sign (Signer 2), Broadcast & Post Double-Entry GL"]
```

---

## 5. Kontrak REST API (`src/app/api/...`)

### 5.1 `POST /api/v1/firewall/execute`
Endpoint utama yang dipanggil oleh AI Agent SDK / MCP Tool maupun Interactive Agent Simulator di UI.

- **Request Body**:
  ```json
  {
    "agent_id": "spendguard-agent-01",
    "vendor_address": "Hlius11111111111111111111111111111111111111",
    "vendor_name": "Helius RPC Node",
    "token_symbol": "USDC",
    "amount": 4.50,
    "gl_code": "6110",
    "intent_text": "Pay monthly Helius Devnet archive RPC invoice #INV-2026-8841"
  }
  ```
- **Response (`200 OK` - Zone 1 Auto-Approved)**:
  ```json
  {
    "tx_id": "8f14e45f-ceea-467f-a813-14b887a1c922",
    "status": "APPROVED",
    "zone": "ZONE_1_AUTO",
    "amount_usd": 4.50,
    "cost_center": "CC-ENG",
    "resolved_gl_code": "6110",
    "intent_hash": "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
    "memo_payload": {
      "v": 1,
      "ag": "spendguard-agent-01",
      "vn": "Helius RPC Node",
      "cat": "6110",
      "ih": "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
    },
    "simulation": {
      "net_balance_diff_usd": 4.50,
      "velocity_count_60s": 1,
      "cpi_safe": true
    },
    "solana_signature": "5KtPn1...xyz",
    "solscan_url": "https://solscan.io/tx/5KtPn1...xyz?cluster=devnet",
    "journal_id": "JRN-20261128-0001"
  }
  ```
- **Response (`202 Accepted` - Zone 2 Soft-Block)**:
  ```json
  {
    "tx_id": "c9a646d3-9c61-4d7e-8a6b-91f8e21a3011",
    "status": "SOFT_BLOCK",
    "zone": "ZONE_2_SOFT",
    "block_reason_code": "UNAUTHORIZED_GL_CODE",
    "clearing_account": "2010 - Pending Agent Disbursements (Clearing)",
    "expires_at": "2026-11-28T15:10:00Z",
    "ttl_seconds": 600,
    "blink_url": "https://dial.to/?action=solana-action:http://localhost:3000/api/actions/approve/c9a646d3-9c61-4d7e-8a6b-91f8e21a3011"
  }
  ```
- **Response (`403 Forbidden` - Zone 3 Hard-Block & Kill-Switch)**:
  ```json
  {
    "tx_id": "f47ac10b-58cc-4372-a567-0e02b2c3d479",
    "status": "HARD_BLOCK",
    "zone": "ZONE_3_HARD",
    "block_reason_code": "EXCEEDS_HARD_CAP",
    "kill_switch_activated": true,
    "agent_is_frozen": true,
    "freeze_tx_signature": "3xYz99...abc"
  }
  ```

---

### 5.2 `POST /api/v1/firewall/decision`
Dipanggil saat CFO menekan tombol aksi pada item `SOFT_BLOCK` di Dashboard UI atau melalui webhook Telegram.

- **Request Body**:
  ```json
  {
    "tx_id": "c9a646d3-9c61-4d7e-8a6b-91f8e21a3011",
    "decision": "APPROVE_ONCE",
    "override_gl_code": "6199",
    "cfo_actor": "CFO-Dashboard-Wallet"
  }
  ```
  - Nilai `decision` yang didukung:
    - `APPROVE`: Setujui transaksi *Soft-Block* untuk vendor yang sudah terdaftar.
    - `APPROVE_ONCE`: Setujui 1x untuk vendor yang belum ada di whitelist; sistem otomatis memaksa `resolved_gl_code = '6199'` (`Uncategorized Operational Expense`, `CC-GEN`) tanpa mendaftarkan vendor ke tabel `vendor_whitelist`.
    - `APPROVE_AND_WHITELIST`: Setujui transaksi sekaligus simpan `vendor_address` dan `vendor_name` ke tabel `vendor_whitelist` dengan `default_gl_code = override_gl_code`.
    - `REJECT`: Batalkan voucher (`status = 'REJECTED'`), bebaskan nilai dari Pending Commitments `2010`.
    - `REJECT_AND_FREEZE`: Batalkan voucher sekaligus jalankan `emergency_freeze` untuk membekukan agen.

---

### 5.3 `GET & POST /api/actions/approve/[tx_id]` (Solana Actions / Blinks)
Mematuhi spesifikasi Solana Actions v1:
- **`GET`**: Mengembalikan JSON `ActionGetResponse` berisi judul voucher, jumlah USD, nama vendor, kode alasan *Soft-Block* (`AMOUNT_THRESHOLD` / `UNWHITELISTED_VENDOR` / `UNAUTHORIZED_GL_CODE`), waktu sisa sebelum TTL 10 menit habis, serta 3 tombol parameter aksi (`Approve / Co-Sign`, `Approve Once (GL 6199)`, `Reject & Freeze`).
- **`POST`**: Menerima `{ "account": "<CFO_PUBKEY>" }`, memvalidasi bahwa voucher masih berstatus `SOFT_BLOCK` dan `NOW() < expires_at`, menyusun transaksi Solana dengan *recent blockhash* terbaru + instruksi SPL Memo + tanda tangan Co-Signer, dan mengembalikan `ActionPostResponse` berisi transaksi ter-serialisasi base64 untuk ditandatangani dan dikirim oleh dompet CFO.

---

### 5.4 `POST /api/webhooks/telegram`
Menangani callback dari tombol Inline Keyboard Telegram Bot:
- Format `callback_data`: `sg:<action>:<tx_id>` (contoh: `sg:approve:c9a6...`, `sg:once:c9a6...`, `sg:reject:c9a6...`, `sg:freeze:c9a6...`).
- Memverifikasi header `X-Telegram-Bot-Api-Secret-Token` dan memastikan `chat.id` cocok dengan `TELEGRAM_CFO_CHAT_ID`.
- Memanggil logika keputusan yang sama dengan `/api/v1/firewall/decision`, lalu memperbarui pesan Telegram (`editMessageText`) dengan status penyelesaian, `Journal_ID`, dan tautan Solscan.

---

### 5.5 `GET /api/v1/coa`, `POST /api/v1/coa`, `DELETE /api/v1/coa`
Mengelola Master Chart of Accounts:
- `GET`: Mengembalikan seluruh baris `chart_of_accounts` diurutkan berdasarkan `gl_code ASC`.
- `POST`: Menerima `{ "gl_code": "6160", "account_name": "Security Audit Services", "cost_center": "CC-SEC" }`. Memvalidasi bahwa `gl_code` diawali angka `6` (Expense) dan terdiri dari 4 digit, lalu menyimpan dengan `account_type = 'EXPENSE'` dan `is_system_default = false`.
- `DELETE`: Menerima `?gl_code=6160`. Menolak penghapusan (`400 Bad Request`) jika `is_system_default = true` atau jika kode tersebut sudah digunakan di tabel `general_ledger`.

---

### 5.6 `GET /api/v1/ledger/export?format=csv|quickbooks|xero`
Menghasilkan file unduhan langsung (`Content-Disposition: attachment`) dari tabel `general_ledger` (hanya transaksi yang sudah **Settled On-Chain**):
1. **`format=csv` (Universal Audit CSV)**:
   Header wajib:
   ```csv
   Journal_ID,Timestamp,Agent,Cost_Center,Vendor,GL_Code,Account_Name,Debit_USDC,Credit_USDC,Memo_Hash,Solscan_URL
   ```
2. **`format=quickbooks` (QuickBooks Journal Entry CSV)**:
   Memetakan `Journal_ID` ke `JournalNo`, `Timestamp` ke `JournalDate`, `GL_Code + Account_Name` ke `AccountName`, `Debit_USDC` ke `Debits`, `Credit_USDC` ke `Credits`, `Memo_Hash` ke `Description`, dan `Cost_Center` ke `Class`.
3. **`format=xero` (Xero Manual Journal CSV)**:
   Memetakan ke kolom standar Xero: `*Narration`, `*Date`, `*AccountCode`, `*TaxRate` (`Tax Exempt (0%)`), `*Amount` (positif untuk Debit, negatif untuk Credit), dan `TrackingName1` (`Cost_Center`).

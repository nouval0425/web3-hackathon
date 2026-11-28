# SpendGuard: Step-by-Step Implementation Plan (IMPLEMENTATION_PLAN)

## 1. Prinsip Eksekusi & Urutan Pembangunan

Rencana implementasi ini membagi pembangunan **SpendGuard Single-Screen 1-Day MVP** ke dalam 6 fase deterministik yang dapat diverifikasi satu per satu. Setiap fase wajib memperbarui `progress.txt` setelah selesai dan mencatat setiap koreksi teknis di `lessons.md` sesuai aturan di `note.md`.

---

## 2. Fase 1: Inisialisasi Proyek, Skema Supabase & Seed Data Akuntansi
**Tujuan**: Menyiapkan struktur monorepo (`Next.js 14` + `Rust Workspace`), mengeksekusi DDL database Supabase, dan melakukan seeding Master Chart of Accounts (`chart_of_accounts`), agen default `spendguard-agent-01` (`agent_policies`), serta `vendor_whitelist`.

### Langkah Kerja:
1. Buat file migrasi `supabase/migrations/001_initial_schema.sql` yang berisi:
   - Tabel `chart_of_accounts` dengan 9 akun default (`1010`, `1020`, `2010`, `6110`, `6120`, `6130`, `6140`, `6150`, `6199`) dan `is_system_default = true`.
   - Tabel `agent_policies` dengan seed `spendguard-agent-01` (`cost_center = 'CC-ENG'`, `allowed_gl_codes = ['6110','6120','6130','6199']`, limit <\$10 / \$10–\$200 / >\$200, velocity 5 tx/60s).
   - Tabel `vendor_whitelist` dengan seed `Helius RPC Node` (`6110`), `OpenAI Inference Gateway` (`6120`), `Pyth Data Feed` (`6130`), dan `GrowthAds Marketing Agency` (`6140`).
   - Tabel `transactions_ledger` (mendukung status `SIMULATING`, `APPROVED`, `SOFT_BLOCK`, `HARD_BLOCK`, `REJECTED`, `EXPIRED`, kolom akuntansi inti `approval_mode` (`AUTO` | `MANUAL`), `debit_gl_code`, `debit_account_name`, `credit_gl_code` (`1010`), `credit_account_name` (`Solana Treasury Vault (USDC)`), `cost_center`, `memo_hash`, `tx_signature`, `gas_fee_sol NUMERIC(18, 9) NULL` dari `meta.fee / 1e9`, referensi Off-GL Commitment tag `2010`, dan `expires_at` +600 detik).
   - Tabel `general_ledger` (dengan constraint keseimbangan `entry_side = 'DEBIT' | 'CREDIT'` dalam single functional currency USDC, serta metadata audit `gas_fee_sol`).
2. Aktifkan publikasi **Supabase Realtime** untuk tabel `agent_policies`, `transactions_ledger`, `general_ledger`, dan `chart_of_accounts`.
3. Buat modul `src/lib/types.ts` dan `src/lib/supabase.ts` di Next.js 14.

### Kriteria Verifikasi Fase 1:
- Query `SELECT gl_code, account_name, cost_center FROM chart_of_accounts` mengembalikan 9 akun korporat bawaan.
- Query `SELECT agent_id, cost_center, allowed_gl_codes FROM agent_policies` mengembalikan `spendguard-agent-01` dengan `CC-ENG`.

---

## 3. Fase 2: Lapis 2 On-Chain Smart Contract (`programs/spendguard/`)
**Tujuan**: Membangun dan men-deploy program Anchor `spendguard-guard` ke Solana Devnet yang menegakkan tanda tangan ganda **2-of-2**, Atomic Hard Cap, inspeksi keberadaan SPL Memo, dan instruksi `emergency_freeze`.

### Langkah Kerja:
1. Implementasikan `programs/spendguard/src/lib.rs`:
   - State `TreasuryVault` PDA (`authority`, `firewall_cosigner`, `usdc_mint`, `usdc_token_account`, `global_paused`, `bump`).
   - State `AgentPolicy` PDA (`treasury_vault`, `agent_id`, `session_signer`, `cost_center`, `hard_cap_per_tx_usdc`, `daily_cap_usdc`, `daily_spent_usdc`, `last_reset_day`, `is_frozen`, `bump`).
   - Instruksi `initialize_vault`, `upsert_agent_policy`, `execute_guarded_spend`, `emergency_freeze`, dan `unfreeze_agent`.
2. Tambahkan validasi sysvar `Instructions` di dalam `execute_guarded_spend` untuk memastikan transaksi yang sama memiliki instruksi ke program SPL Memo (`MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr`).
3. Tulis pengujian unit/integrasi Anchor & LiteSVM untuk memverifikasi:
   - Transaksi tanpa tanda tangan `firewall_cosigner` (Signer 2) gagal.
   - Transaksi dengan nominal `> hard_cap_per_tx_usdc` (\$200.00) gagal secara atomik (`ExceedsAtomicHardCap`).
   - Transaksi saat `is_frozen == true` gagal (`AgentFrozen`).

### Kriteria Verifikasi Fase 2:
- `cargo check` / `anchor build` berhasil tanpa error.
- Seluruh pengujian smart contract lulus 100%.

---

## 4. Fase 3: Lapis 1 Off-Chain Rust Firewall Engine (`services/firewall-engine/`)
**Tujuan**: Membangun microservice Rust dengan **Axum** dan **LiteSVM** untuk menjalankan simulasi pra-eksekusi, aturan 3-Zona, validasi akuntansi (`UNWHITELISTED_VENDOR` & `UNAUTHORIZED_GL_CODE`), dan pembubuhan tanda tangan Co-Signer (Signer 2).

### Langkah Kerja:
1. Implementasikan `services/firewall-engine/src/simulator.rs`:
   - Memuat state akun `TreasuryVault` dan token account ke dalam instance `LiteSVM` (atau memverifikasi via RPC `simulateTransaction` di Devnet).
   - Menghitung `simulated_balance_diff_usd` dan memeriksa seluruh instruksi transaksi terhadap daftar terlarang (`SetAuthority`, `Approve` delegate, `Assign`, atau CPI ke program asing).
2. Implementasikan `services/firewall-engine/src/rules.rs`:
   - Mengecek status `agent.is_frozen`.
   - Menghitung jumlah transaksi agen dalam 60 detik terakhir (`velocity_count_60s`). Jika `> 5`, picu `ZONE_3_HARD` (`VELOCITY_LIMIT`) + panggil on-chain `emergency_freeze`.
   - Jika `amount_usd > 200.00` atau `malicious_cpi == true` atau `balance_diff > amount_usd`, picu `ZONE_3_HARD` + panggil on-chain `emergency_freeze`.
   - Mengecek `vendor_whitelist`: jika vendor tidak ditemukan, picu `ZONE_2_SOFT` dengan `block_reason_code = "UNWHITELISTED_VENDOR"`, `clearing_gl_code = "2010"`, dan `expires_at = NOW() + 600s`.
   - Mengecek `allowed_gl_codes`: jika `vendor.default_gl_code` tidak ada di `agent.allowed_gl_codes`, picu `ZONE_2_SOFT` dengan `block_reason_code = "UNAUTHORIZED_GL_CODE"`, `clearing_gl_code = "2010"`, dan `expires_at = NOW() + 600s`.
   - Jika `amount_usd >= 10.00` (hingga \$200.00), picu `ZONE_2_SOFT` dengan `block_reason_code = "AMOUNT_THRESHOLD"`.
   - Jika `amount_usd < 10.00` dan lolos semua cek di atas, picu `ZONE_1_AUTO`.
3. Implementasikan `services/firewall-engine/src/cosigner.rs`:
   - Menyusun payload SPL Memo JSON:
     `{"v":1,"ag":"<agent_id>","vn":"<vendor_name>","cat":"<resolved_gl_code>","ih":"<sha256_intent_hash>"}`
   - Menandatangani transaksi dengan `FIREWALL_COSIGNER_SECRET_KEY` (Signer 2) dan mengirimkannya ke Solana Devnet.

### Kriteria Verifikasi Fase 3:
- Endpoint `POST http://127.0.0.1:8081/inspect-and-sign` merespons dalam < 400ms untuk ke-5 skenario uji.

---

## 5. Fase 4: Next.js 14 API Gateway, Two-Stage Accounting, Telegram Bot & Solana Blinks (`src/app/api/`)
**Tujuan**: Menghubungkan UI, Agent SDK, Telegram Bot, dan Solana Actions/Blinks ke Rust Firewall Engine dan Supabase.

### Langkah Kerja:
1. Buat `src/lib/accounting.ts`:
   - Fungsi `postSettledDoubleEntryJournal(tx)`: Hanya dipanggil saat transaksi mencapai status `APPROVED` (`confirmed` di Solana Devnet) dengan `tx_signature` valid dan `gas_fee_sol` terambil dari `meta.fee / 1e9`. Menghasilkan `Journal_ID` (`JRN-YYYYMMDD-XXXX`) dan memasukkan 2 baris seimbang dalam *single functional currency* (USDC) ke tabel `general_ledger`:
     - Baris 1 (`DEBIT`): `gl_code = debit_gl_code` (atau `6199` dengan `cost_center = 'CC-GEN'` jika `decision === 'APPROVE_ONCE'`), `debit_usdc = amount_usdc`, `credit_usdc = 0`, `gas_fee_sol = meta.fee / 1e9`.
     - Baris 2 (`CREDIT`): `gl_code = '1010'`, `account_name = 'Solana Treasury Vault (USDC)'`, `cost_center = 'CC-TREASURY'`, `debit_usdc = 0`, `credit_usdc = amount_usdc`, `gas_fee_sol = meta.fee / 1e9`.
   - Fungsi formatter ekspor CSV untuk 3 format:
     - **Universal Audit CSV**: `Journal_ID,Timestamp,Agent,Cost_Center,Vendor,GL_Code,Account_Name,Debit_USDC,Credit_USDC,Memo_Hash,Solscan_URL`
     - **QuickBooks CSV/IIF**
     - **Xero Manual Journal CSV**
2. Implementasikan route API di `src/app/api/`:
   - `src/app/api/v1/firewall/execute/route.ts`
   - `src/app/api/v1/firewall/decision/route.ts` (mendukung `APPROVE`, `APPROVE_ONCE` -> `6199`, `APPROVE_AND_WHITELIST`, `REJECT`, `REJECT_AND_FREEZE` + pemeriksaan TTL 600 detik).
   - `src/app/api/v1/agent/freeze/route.ts`
   - `src/app/api/v1/coa/route.ts` (GET, POST akun `6xxx` baru, DELETE akun non-default).
   - `src/app/api/v1/ledger/export/route.ts`
   - `src/app/api/v1/faucet/route.ts`
   - `src/app/api/actions/approve/[tx_id]/route.ts` & `src/app/actions.json/route.ts` (Solana Blinks).
   - `src/app/api/webhooks/telegram/route.ts` (Telegram Inline Buttons callback handler).

### Kriteria Verifikasi Fase 4:
- Transaksi `SOFT_BLOCK` menambah nilai `Pending Commitments (2010)` dan mengirim notifikasi Telegram + link Blink, tanpa menulis baris ke `general_ledger`.
- Saat `APPROVE_ONCE` dipanggil pada vendor asing, transaksi *settled* di Devnet dan terbukukan ke `6199 - Uncategorized Operational Expense (CC-GEN)` di `general_ledger`.

---

## 6. Fase 5: Pembangunan Single-Screen Command Center UI (`src/components/` & `src/app/page.tsx`)
**Tujuan**: Membangun antarmuka pengguna satu layar penuh menggunakan functional components di `src/components/` dan Tailwind CSS (tanpa inline style).

### Langkah Kerja:
1. Konfigurasikan variabel CSS semantik di `src/app/globals.css` dan `tailwind.config.ts` (siap menerima `DESIGN.md` kapan saja).
2. Bangun ke-7 komponen fungsional di `src/components/`:
   - `TopBar.tsx` (Saldo `1010` USDC, `1020` SOL, `2010` Pending Commitments, status `spendguard-agent-01`, tombol CoA Modal, Faucet, Kill-Switch, Telegram Config, dan CFO Wallet Connect).
   - `AgentSimulator.tsx` (5 preset skenario + tombol Velocity Burst Attack + form kustom berlabel aksesibel).
   - `CoaModal.tsx` (Tabel Master CoA + tambah akun `6xxx` + hapus akun kustom).
   - `FirewallFeed.tsx` (Antrean Unapproved Vouchers dengan countdown 10 menit & tombol `Approve`, `Approve Once (6199)`, `Approve & Whitelist`, `Reject`, `Reject & Freeze` + stream inspeksi `LiteSVM`).
   - `GeneralLedgerTable.tsx` (Tabel Double-Entry dengan verifikasi `Debit == Credit`, pop-over JSON SPL Memo, link Solscan Devnet, dan 3 tombol ekspor 1-klik).
   - `TelegramConfigModal.tsx`
   - `WalletConnectButton.tsx`
3. Rakit seluruh komponen di `src/app/page.tsx` dengan subscription **Supabase Realtime** sehingga setiap perubahan status langsung tercermin di layar dalam hitungan milidetik.

---

## 7. Fase 6: Verifikasi End-to-End & Audit Antislop Mode 2 (AFTER)
**Tujuan**: Memastikan aplikasi berjalan tanpa error konsol, lolos semua skenario fungsional, dan menjalani audit **Antislop Mode 2 (After)** seperti yang dipilih pada awal sesi.

### Langkah Kerja:
1. Jalankan build & server aplikasi (`bun run build` & `cargo test`), periksa tidak ada error TypeScript, Rust, maupun console browser (Antislop R-35).
2. Klik dan uji seluruh elemen interaktif satu per satu pada viewport Mobile, Tablet, dan Desktop:
   - Skenario 1 (<\$10 Auto-Approve ke `6110`) -> langsung settled & masuk General Ledger.
   - Skenario 2 (\$45 Soft-Block ke `6120`) -> masuk antrean `2010`, klik Approve -> settled & masuk General Ledger.
   - Skenario 3 (\$8 Unauthorized GL Code `6140` oleh agen `CC-ENG`) -> tertahan di Soft-Block `UNAUTHORIZED_GL_CODE`.
   - Skenario 4 (\$15 Unwhitelisted Vendor) -> tertahan di Soft-Block `UNWHITELISTED_VENDOR`, klik `Approve Once` -> settled & masuk General Ledger di bawah akun `6199 (CC-GEN)`.
   - Skenario 5 (\$500 Prompt Injection / Velocity > 5 tx/menit) -> langsung `HARD_BLOCK` & memicu `emergency_freeze` (`FROZEN`).
   - Tambah & hapus akun `6xxx` di `CoaModal`.
   - Unduh dan verifikasi kolom `Universal Audit CSV`, `QuickBooks CSV`, dan `Xero CSV`.
3. Setelah `DESIGN.md` dikirimkan dan diterapkan, jalankan audit **Antislop Mode 2 (After)** dan hasilkan laporan temuan bernomor di `anti-slop/audit-001-YYYY-MM-DD.md` untuk ditinjau pengguna.

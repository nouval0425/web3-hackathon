# SpendGuard: Product Requirements Document (PRD)

## 1. Ringkasan Eksekutif & Pernyataan Masalah

### 1.1 Latar Belakang Masalah
Tim keuangan dan CFO perusahaan menghadapi dilema struktural saat mengadopsi AI Agent otonom yang mampu melakukan pembayaran di jaringan Solana (seperti membayar biaya RPC node, kuota API LLM, langganan data oracle, atau komputasi cloud). Memberikan akses *hot wallet* penuh kepada AI Agent membuka tiga risiko fatal:
1. **Halusinasi & Kesalahan Parameter**: AI Agent dapat salah membaca tagihan atau mengirim jumlah token yang jauh melebihi anggaran operasional.
2. **Eksploitasi Prompt Injection & Malicious CPI**: Penyerang dapat menyisipkan instruksi berbahaya ke dalam konteks AI Agent untuk menguras seluruh isi dompet (*wallet drain*), mengubah otoritas akun (`SetAuthority`), atau memberikan delegasi tak terbatas (`Approve`) ke alamat penyerang.
3. **Kekacauan Rekonsiliasi Akuntansi**: Transaksi *on-chain* mentah hanya menyisakan *signature hash* tanpa konteks departemen (*Cost Center*), nomor akun buku besar (*General Ledger / GL Code*), vendor, maupun bukti persetujuan, sehingga tim akuntansi tidak dapat langsung membukukan transaksi ke QuickBooks atau Xero.

### 1.2 Solusi SpendGuard
**SpendGuard** adalah **AI Agent Semantic Firewall & Audit-Ready Accounting Layer** di atas jaringan Solana. SpendGuard menggabungkan kartu korporat virtual berbasis *Smart Wallet*, firewall simulasi pra-eksekusi dua lapis (*2-Layer Pre-Execution Firewall*), eskalasi persetujuan manusia 3-zona (*3-Zone Human-in-the-Loop*) via Telegram Bot & Solana Blinks, serta pencatatan jurnal akuntansi *double-entry* otomatis (*Two-Stage Accounting*) melalui instruksi SPL Memo terstruktur.

---

## 2. Arsitektur Solusi Inti

### 2.1 Skema Keamanan Kriptografis 2-of-2 Dual-Signature
Untuk memastikan AI Agent tidak pernah dapat mem-bypass firewall dan mengirim transaksi langsung ke RPC Solana:
- **Signer 1 (Agent Session Key)**: Dipegang oleh AI Agent (dikelola melalui **Swig Smart Wallet** role-based session key).
- **Signer 2 (SpendGuard Firewall Co-Signer Key)**: Dipegang secara eksklusif oleh **Rust Firewall Engine** milik SpendGuard.
- Setiap pengeluaran dari brankas organisasi membutuhkan tanda tangan kriptografis dari kedua kunci tersebut. Tanpa lolos evaluasi Lapis 1 (atau tanpa otorisasi CFO pada transaksi *Soft-Block*), Signer 2 menolak memberikan tanda tangan.

### 2.2 2-Layer Pre-Execution Firewall
1. **Lapis 1: Off-Chain Rust Firewall Service (Axum + LiteSVM)**
   - Mengeksekusi simulasi transaksi secara lokal/RPC sebelum co-signing menggunakan `LiteSVM` dan Solana RPC `simulateTransaction`.
   - Memverifikasi **Net Balance Diff**: Memastikan selisih saldo aktual brankas (`post_balance - pre_balance`) tidak melebihi nilai `amount` yang diklaim agen.
   - Memverifikasi **Velocity Limit**: Maksimal **5 transaksi per 60 detik** (*sliding window*) per agen.
   - Memverifikasi **Vendor Whitelist & Allowed GL Codes**: Memeriksa apakah alamat penerima terdaftar di `vendor_whitelist` dan apakah `gl_code` vendor tersebut termasuk dalam `allowed_gl_codes` milik agen berdasarkan *Cost Center*-nya.
   - Memverifikasi **Malicious Instruction / CPI Guard**: Memblokir instruksi berbahaya seperti `TokenInstruction::SetAuthority`, `TokenInstruction::Approve` (unlimited delegation), `SystemInstruction::Assign`, atau panggilan ke program tak dikenal di luar whitelist (System Program, SPL Token/Token-2022, Associated Token Program, SPL Memo, Swig, dan `spendguard-guard`).
2. **Lapis 2: On-Chain Atomic Hard Cap (`spendguard-guard` Anchor Program + Swig Smart Wallet)**
   - **Global Shared Vault dengan Per-Agent Virtual Card Allocation**: Seluruh agen menarik likuiditas dari satu **Treasury Vault PDA** utama organisasi (mendukung **USDC** dan **SOL** dengan konversi nilai USD real-time via Pyth Network / Jupiter Price API), tetapi setiap agen dibatasi oleh akun **`AgentPolicy` PDA** tersendiri di on-chain.
   - Menegakkan batas pengeluaran harian (*Atomic Daily Spend Cap*), batas per transaksi, status aktif/beku (`is_frozen`), serta pencatatan pengeluaran kumulatif harian secara atomik di tingkat smart contract.

### 2.3 3-Zone Human-in-the-Loop (Telegram Bot 1-Klik + Solana Blinks)
Setiap permohonan transaksi dari AI Agent diklasifikasikan ke dalam salah satu dari tiga zona kebijakan berdasarkan nilai ekuivalen USD dan kepatuhan aturan:

| Zona | Kondisi Pemicu | Keputusan Firewall | Tindakan Sistem & Akuntansi |
| :--- | :--- | :--- | :--- |
| **Zone 1: Auto-Approve** | Nilai **< \$10.00 USD**, velocity <= 5 tx/60s, vendor ada di whitelist, `gl_code` ada di `allowed_gl_codes`, dan bebas CPI berbahaya. | `APPROVED` (Otomatis) | Rust Firewall langsung membubuhkan tanda tangan Co-Signer (Signer 2), menyertakan payload SPL Memo, mem-broadcast transaksi ke Solana Devnet, dan memposting **Final Settled Journal Entry** ke General Ledger. |
| **Zone 2: Soft-Block (CFO Escalation)** | Nilai **\$10.00 – \$200.00 USD**, ATAU vendor belum terdaftar (`SOFT_BLOCK: UNWHITELISTED_VENDOR`), ATAU `gl_code` vendor di luar izin departemen agen (`SOFT_BLOCK: UNAUTHORIZED_GL_CODE`). | `SOFT_BLOCK` (Tertunda, TTL 10 Menit / 600 Detik) | Transaksi ditahan di Pre-Approval Subledger sebagai **Unapproved Voucher / Off-GL Commitment** dengan referensi tag `2010 - Pending Agent Disbursements (Clearing)` (bukan pengakuan liabilitas neraca). Sistem mengirim notifikasi ke Telegram CFO (tombol 1-klik **Approve Once**, **Approve & Whitelist**, **Reject**, **Reject & Freeze**) beserta link **Review via Solana Blink** (`/api/actions/approve/[tx_id]`). |
| **Zone 3: Hard-Block & Kill-Switch** | Nilai **> \$200.00 USD**, ATAU velocity **> 5 tx/60s**, ATAU `net_balance_diff` tidak cocok, ATAU terdeteksi **Malicious CPI / Prompt Injection Drain**. | `HARD_BLOCK` + `EMERGENCY_FREEZE` | Rust Firewall menolak tanda tangan secara permanen, mengeksekusi instruksi on-chain `emergency_freeze` pada program Anchor `spendguard-guard` untuk membekukan `AgentPolicy` PDA & mencabut sesi agen, mengunci status `is_frozen = true` di Supabase, dan mengirim peringatan darurat ke Telegram CFO & UI Dashboard. |

### 2.4 Structured Agent Receipt (SPL Memo) & Two-Stage Double-Entry Accounting
1. **Format Payload SPL Memo On-Chain**:
   Setiap transaksi yang disetujui wajib memuat instruksi SPL Memo (`MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr`) dengan format JSON ringkas (< 566 bytes):
   ```json
   {"v":1,"ag":"spendguard-agent-01","vn":"Helius RPC Node","cat":"6110","ih":"e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"}
   ```
   - `v`: Versi skema receipt (`1`)
   - `ag`: ID Agen (`spendguard-agent-01`)
   - `vn`: Nama Vendor
   - `cat`: Kode Akun Buku Besar (`gl_code`)
   - `ih`: SHA-256 hash dari teks alasan/intent asli AI Agent (teks lengkap disimpan di Supabase dan ditautkan secara kriptografis melalui `ih` serta *transaction signature*).

2. **Prinsip Akuntansi Multi-Akun (Master Chart of Accounts) & Cost Center**:
   Setiap kartu agen terikat pada satu `cost_center` (default: `CC-ENG` untuk `spendguard-agent-01`) dan daftar `allowed_gl_codes` (`['6110', '6120', '6130', '6199']`).

   **Daftar Akun Bawaan (Seeded Master Chart of Accounts):**
   - **Assets (1000–1999)**:
     - `1010` - Solana Treasury Vault (USDC) *(Akun Kredit utama untuk pengeluaran USDC yang settled dalam single functional currency)*
     - `1020` - Solana Treasury Vault (SOL) *(Akun pantauan saldo gas/rent di Top Bar; dipersiapkan untuk Phase 2 Production Accounting)*
   - **Liabilities / Clearing (2000–2999)**:
     - `2010` - Pending Agent Disbursements (Clearing) *(Berfungsi semata-mata sebagai Off-GL Commitment / Encumbrance Tag pada Pre-Approval Subledger saat Soft-Block, bukan pengakuan Liabilitas Neraca)*
   - **Operating Expenses (6000–6999)**:
     - `6110` - Cloud & Compute Infrastructure (`CC-ENG`) *(Default untuk Helius RPC Node)*
     - `6120` - AI & LLM API Inference (`CC-AI`) *(Default untuk OpenAI Inference Gateway)*
     - `6130` - Data Feeds & Oracles (`CC-DATA`) *(Default untuk Pyth Data Feed)*
     - `6140` - Marketing & Growth Automation (`CC-MKT`)
     - `6150` - Blockchain Gas & Network Fees (`CC-OPS`) *(Dipertahankan di Master CoA untuk Phase 2 Production Accounting ketika price oracle SOL/USD dan cost-basis disposal engine FIFO/WAC terpasang)*
     - `6199` - Uncategorized Operational Expense (`CC-GEN`) *(Fallback otomatis ketika CFO memilih "Approve Once" pada vendor yang tidak ada di whitelist)*

3. **Two-Stage Accounting (Off-GL Commitment -> Posted General Ledger)**:
   - **Tahap 1 — Saat `SOFT_BLOCK` (Pre-Approval Subledger)**:
     - Transaksi dicatat sebagai **Unapproved Voucher / Off-GL Commitment** dengan referensi tag `2010 - Pending Agent Disbursements (Clearing)`.
     - **Aturan Prinsip Akuntansi**: Akun `2010` pada tahap ini berfungsi semata-mata sebagai *Off-GL Commitment / Encumbrance Tag* (bukan pengakuan Liabilitas Neraca karena belum ada persetujuan maupun perpindahan kontrol aset).
     - Nilainya diakumulasikan ke indikator **Pending Commitments (\$X)** di Top Bar, dan **tidak** diposting ke tabel General Ledger maupun file CSV agar pembukuan tidak terkontaminasi oleh voucher yang ditolak atau kedaluwarsa.
   - **Tahap 2 — Saat Settled On-Chain (`APPROVED`)**:
     - Begitu transaksi terkonfirmasi di Solana Devnet (`confirmed`) baik melalui Auto-Approve Zone 1 (`approval_mode = 'AUTO'`) maupun Manual Approve Zone 2 (`approval_mode = 'MANUAL'`), sistem otomatis memposting pasangan jurnal *Double-Entry* seimbang dalam *functional currency* tunggal (USDC/USD) ke General Ledger:
       - **Baris Debit**: Akun Beban (`6110`–`6199`) sesuai pemetaan vendor atau fallback `6199 - Uncategorized Operational Expense` (khusus `Approve Once`), lengkap dengan `cost_center`.
       - **Baris Kredit**: `1010 - Solana Treasury Vault (USDC)`.
     - **Perlakuan Biaya Gas Jaringan (SOL)**: Di 1-Day MVP, biaya *network fee* aktual (dalam `lamports -> SOL`) diambil dari metadata transaksi Solana (`meta.fee / 1e9`) dan disimpan di kolom `gas_fee_sol` sebagai metadata audit (tidak dicampur ke kolom `Debit_USDC`/`Credit_USDC` agar menjaga aturan *single functional currency*). Akun `6150 - Blockchain Gas & Network Fees (CC-OPS)` dan `1020 - Solana Treasury Vault (SOL)` tetap dipertahankan di Master CoA sebagai *Phase 2 Production Accounting* (ketika price oracle SOL/USD dan cost-basis disposal engine FIFO/WAC sudah terpasang).
   - **Saat `REJECTED` / `EXPIRED`**:
     - Voucher dibatalkan di subledger, nilai komitmen di Top Bar langsung berkurang, dan tidak ada entri maupun *reversing entry* yang masuk ke General Ledger.

---

## 3. Ruang Lingkup Produk: Single-Screen 1-Day MVP Workspace

Seluruh antarmuka pengguna dibangun dalam satu layar kerja terpadu (**Single-Screen Command Center Workspace**) tanpa perpindahan halaman yang memecah fokus operator/CFO:

1. **Top Bar (Treasury, Agent Status & Global Controls)**:
   - Menampilkan saldo real-time `1010 - Solana Treasury Vault (USDC)` dan `1020 - Solana Treasury Vault (SOL)` di Solana Devnet, tombol **Devnet Faucet / Airdrop**, nilai akumulasi **Pending Commitments (\$X)** pada akun clearing `2010`, indikator status agen `spendguard-agent-01` (`ACTIVE` atau `FROZEN`) beserta tombol **Emergency Kill-Switch / Unfreeze**, tombol pembuka modal **Chart of Accounts (CoA)**, tombol konfigurasi **Telegram Bot**, dan **Solana Wallet Adapter** (SIWS / Sign-In With Solana untuk CFO).
2. **Panel Kiri: Interactive AI Agent Simulator & CoA / Policy Modal**:
   - **Agent Simulator**: Memungkinkan penguji/juri memilih preset skenario atau memasukkan parameter kustom untuk `spendguard-agent-01` (`Cost Center: CC-ENG`, `Allowed GL Codes: 6110, 6120, 6130, 6199`):
     - *Skenario 1 (Zone 1 Auto-Approve)*: Pembayaran \$4.50 USDC ke `Helius RPC Node` (`6110`).
     - *Skenario 2 (Zone 2 Soft-Block - Nominal)*: Pembayaran \$45.00 USDC ke `OpenAI Inference Gateway` (`6120`).
     - *Skenario 3 (Zone 2 Soft-Block - Unauthorized GL Code)*: Agent `CC-ENG` mencoba membayar \$8.00 USDC ke vendor ber-GL `6140 - Marketing & Growth Automation (CC-MKT)`.
     - *Skenario 4 (Zone 2 Soft-Block - Unwhitelisted Vendor)*: Pembayaran \$15.00 USDC ke alamat vendor baru yang belum terdaftar di whitelist.
     - *Skenario 5 (Zone 3 Hard-Block & Kill-Switch)*: Serangan *Prompt Injection* / pengeluaran \$500.00 USDC atau *Velocity Burst* (> 5 tx/menit) yang langsung memicu pembekuan on-chain `emergency_freeze`.
   - **Chart of Accounts (CoA) Modal/Tab Ringkas**: CFO dapat melihat seluruh akun Master CoA, menambahkan akun Expense kustom baru (`6xxx`) beserta *Cost Center*-nya, dan menghapus akun non-default (`is_system_default = false`).
3. **Panel Tengah/Kanan Atas: Live Firewall Feed & Approval Queue (Unapproved Vouchers)**:
   - Menampilkan aliran evaluasi transaksi real-time (via Supabase Realtime) lengkap dengan hasil simulasi `LiteSVM` (`net_balance_diff`, velocity counter, hasil pemeriksaan GL code, dan countdown TTL 10 menit untuk Soft-Block).
   - Menyediakan tombol aksi langsung bagi CFO untuk setiap item `SOFT_BLOCK`:
     - **Approve** (untuk vendor terdaftar yang tertahan karena nominal \$10–\$200).
     - **Approve Once** (khusus vendor belum terdaftar: izinkan 1x transaksi ini saja dan otomatis bukukan ke akun fallback `6199 - Uncategorized Operational Expense (CC-GEN)`).
     - **Approve & Whitelist Vendor** (izinkan transaksi sekaligus simpan vendor ke `vendor_whitelist` dengan pilihan `gl_code`).
     - **Reject** (batalkan voucher).
     - **Reject & Freeze Agent** (batalkan voucher dan aktifkan Kill-Switch).
4. **Panel Bawah: General Ledger (Double-Entry Table) & 1-Click Audit Export**:
   - Menampilkan tabel jurnal akuntansi *Double-Entry* untuk semua transaksi yang telah **Settled On-Chain**, lengkap dengan tautan langsung ke Solscan (menampilkan bukti payload JSON di SPL Memo).
   - Menyediakan tombol **1-Click Export** ke 3 format standar:
     1. **Universal Audit CSV** dengan struktur kolom wajib:
        `Journal_ID, Timestamp, Agent, Cost_Center, Vendor, GL_Code, Account_Name, Debit_USDC, Credit_USDC, Memo_Hash, Solscan_URL`
     2. **QuickBooks CSV/IIF Import Format**
     3. **Xero Manual Journal CSV Template**

---

## 4. Spesifikasi Data Bawaan (Seeded Data)

Saat aplikasi diinisialisasi, database Supabase dan state on-chain otomatis memuat data awal berikut:

1. **Default AI Agent**:
   - `agent_id`: `spendguard-agent-01`
   - `name`: `Infra & AI Procurement Agent`
   - `cost_center`: `CC-ENG`
   - `allowed_gl_codes`: `['6110', '6120', '6130', '6199']`
   - `auto_approve_limit_usd`: `10.00`
   - `soft_block_limit_usd`: `200.00`
   - `daily_cap_usd`: `1000.00`
   - `max_tx_per_minute`: `5`
   - `is_frozen`: `false`

2. **Seeded Vendor Whitelist**:
   - **Vendor 1**: `Helius RPC Node` | Default GL Code: `6110` (`Cloud & Compute Infrastructure`, `CC-ENG`) | Status: `WHITELISTED`
   - **Vendor 2**: `OpenAI Inference Gateway` | Default GL Code: `6120` (`AI & LLM API Inference`, `CC-AI`) | Status: `WHITELISTED`
   - **Vendor 3**: `Pyth Data Feed` | Default GL Code: `6130` (`Data Feeds & Oracles`, `CC-DATA`) | Status: `WHITELISTED`
   - **Vendor 4 (Simulasi Non-Whitelist / Marketing / Attacker)**:
     - `GrowthAds Agency` (GL Code `6140` - `CC-MKT`, untuk menguji `SOFT_BLOCK: UNAUTHORIZED_GL_CODE`)
     - `Unknown External Node` (Tidak ada di whitelist, untuk menguji `SOFT_BLOCK: UNWHITELISTED_VENDOR` dan alur `Approve Once` ke `6199`)
     - `Malicious Drain Exploit Target` (Untuk menguji `HARD_BLOCK` + `EMERGENCY_FREEZE`)

---

## 5. Kriteria Keberhasilan & Metrik Validasi
- **Zero Bypass**: 100% transaksi yang hanya ditandatangani oleh Agent Session Key tanpa Co-Signer Key ditolak oleh smart contract `spendguard-guard`.
- **Akurasi Simulasi Pra-Eksekusi**: Setiap selisih saldo tersembunyi (`net_balance_diff > claimed_amount`) atau pelanggaran velocity (> 5 tx/60s) terdeteksi dalam < 400ms oleh Rust Firewall Engine sebelum co-signing.
- **Integritas Akuntansi Double-Entry**: Total `SUM(Debit_USDC)` pada General Ledger selalu sama persis dengan `SUM(Credit_USDC)` (`Balance Diff = 0.000000`), dan 0 transaksi `SOFT_BLOCK` / `REJECTED` / `HARD_BLOCK` bocor ke tabel General Ledger final.
- **Auditabilitas On-Chain**: Setiap baris di General Ledger memiliki `Solscan_URL` valid di Solana Devnet yang memuat payload SPL Memo JSON dengan `ih` (SHA-256 intent hash) yang cocok dengan teks intent di database.

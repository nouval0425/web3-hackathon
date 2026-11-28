# SpendGuard: Application Flow & State Machine (APP_FLOW)

## 1. Gambaran Umum Arsitektur Navigasi

SpendGuard dirancang sebagai **Single-Screen 1-Day MVP Command Center Workspace** di route utama (`/`). Seluruh siklus hidup transaksi—mulai dari pemicuan intent oleh AI Agent, inspeksi pra-eksekusi oleh Rust Firewall Engine, eskalasi persetujuan CFO (via UI, Telegram Bot, atau Solana Blinks), hingga pembukuan jurnal *Double-Entry* dan ekspor CSV—berlangsung secara reaktif di satu layar tanpa perpindahan halaman yang memutus konteks.

Selain halaman utama (`/`), aplikasi menyediakan endpoint standar Solana Actions/Blinks (`/api/actions/approve/[tx_id]` dan `/actions.json`) agar CFO dapat meninjau serta menyetujui transaksi *Soft-Block* langsung dari klien Blink atau dompet Solana.

---

## 2. Tata Letak Single-Screen Workspace

```mermaid
flowchart TD
    subgraph TopBar["1. Top Bar: Treasury & Global Controls"]
        TB1["1010: USDC Vault Balance + 1020: SOL Balance"]
        TB2["2010: Pending Commitments ($X)"]
        TB3["Agent Status Badge: spendguard-agent-01 (ACTIVE / FROZEN)"]
        TB4["Buttons: Chart of Accounts Modal | Devnet Faucet | Kill-Switch | CFO Wallet Connect (SIWS)"]
    end

    subgraph MainGrid["Main Workspace Grid"]
        subgraph LeftCol["2. Left Panel: Interactive AI Agent Simulator"]
            SIM1["Agent Profile: spendguard-agent-01 (CC-ENG | Allowed GL: 6110, 6120, 6130, 6199)"]
            SIM2["5 Preset Demo Scenarios + Custom Payload Form"]
            SIM3["Dispatch to Firewall Button (/api/v1/firewall/execute)"]
        end

        subgraph RightCol["3. Right/Center Panel: Live Firewall Feed & Approval Queue"]
            FW1["Real-Time Evaluation Stream (LiteSVM Balance Diff, Velocity, GL Check)"]
            FW2["Unapproved Vouchers Queue (SOFT_BLOCK with 10-Min Countdown Timer)"]
            FW3["CFO Action Controls: Approve | Approve Once (6199) | Approve & Whitelist | Reject | Freeze"]
        end
    end

    subgraph BottomPanel["4. Bottom Panel: General Ledger & 1-Click Audit Export"]
        GL1["Posted Double-Entry Journal Table (Single Currency: Debit 6xxx / Credit 1010 + gas_fee_sol Audit Metadata)"]
        GL2["Cryptographic Proof Links: Intent Hash (ih) + Solscan SPL Memo URL"]
        GL3["1-Click Export: Universal Audit CSV | QuickBooks CSV/IIF | Xero CSV"]
    end

    TopBar --> MainGrid
    LeftCol -->|POST /api/v1/firewall/execute| RightCol
    RightCol -->|On-Chain Settlement| BottomPanel
```

---

## 3. Alur Pengguna & Sistem End-to-End

### 3.1 Alur 1: Inisialisasi Sesi CFO & Pantauan Treasury (Top Bar)
1. **Membuka Aplikasi (`/`)**:
   - Sistem langsung memuat state real-time dari Supabase dan Solana Devnet untuk brankas organisasi serta agen default `spendguard-agent-01`.
   - Top Bar menampilkan:
     - Saldo `1010 - Solana Treasury Vault (USDC)` dalam format tabular.
     - Saldo `1020 - Solana Treasury Vault (SOL)` beserta nilai konversi USD terkini (dari Pyth / Jupiter Price API).
     - Total `2010 - Pending Commitments ($X)` yang dihitung dari seluruh voucher berstatus `SOFT_BLOCK` yang belum kedaluwarsa.
     - Status agen `spendguard-agent-01`: `ACTIVE` (hijau) atau `FROZEN` (merah).
2. **Autentikasi CFO (Sign-In With Solana / SIWS)**:
   - CFO menekan tombol **Connect CFO Wallet** (Phantom / Backpack / Solflare).
   - Wallet menandatangani pesan SIWS untuk mengikat sesi CFO agar berwenang melakukan aksi administratif (menyetujui transaksi *Soft-Block*, menambah akun CoA, mengaktifkan/mematikan Kill-Switch).
   - Untuk kemudahan demo juri, tersedia mode *Demo Operator Session* yang telah terkonfigurasi dengan Devnet Vault Authority.
3. **Top-Up Likuiditas Uji Coba (Devnet Faucet)**:
   - Jika saldo Devnet USDC atau SOL rendah, CFO menekan tombol **Devnet Faucet** di Top Bar untuk melakukan minting USDC Devnet uji coba dan airdrop SOL ke Treasury Vault PDA.

---

### 3.2 Alur 2: Manajemen Master Chart of Accounts (CoA Modal)
1. CFO menekan tombol **Chart of Accounts (CoA)** di Top Bar.
2. Modal **Master Chart of Accounts** terbuka, menampilkan daftar akun yang dikelompokkan berdasarkan tipe:
   - **ASSET**: `1010` (USDC Vault), `1020` (SOL Vault).
   - **LIABILITY**: `2010` (Pending Agent Disbursements - Clearing).
   - **EXPENSE**: `6110` (`CC-ENG`), `6120` (`CC-AI`), `6130` (`CC-DATA`), `6140` (`CC-MKT`), `6150` (`CC-OPS`), `6199` (`CC-GEN`).
3. **Tambah Akun Expense Baru**:
   - CFO mengisi input ringkas: `GL Code` (format `6xxx`, misal `6160`), `Account Name` (misal `Security Auditing Services`), dan `Cost Center` (misal `CC-SEC`), lalu menekan **Add Account**.
   - Akun baru tersimpan di tabel `chart_of_accounts` dengan `is_system_default = false`.
4. **Hapus Akun Non-Default**:
   - Akun bawaan (`is_system_default = true`) menampilkan lencana kunci (`System Default`) dan tombol hapusnya dinonaktifkan.
   - Akun kustom (`is_system_default = false`) yang belum memiliki jurnal terposting dapat dihapus dengan 1 klik.

---

### 3.3 Alur 3: Pemicuan Transaksi AI Agent & Evaluasi 2-Layer Firewall
Saat AI Agent (baik melalui **Interactive Agent Simulator** di panel kiri maupun panggilan REST API eksternal ke `POST /api/v1/firewall/execute`) mengajukan transaksi:

```mermaid
sequenceDiagram
    autonumber
    participant Agent as AI Agent / Simulator (Signer 1)
    participant NextAPI as Next.js API Gateway (/api/v1/firewall/execute)
    participant RustFW as Rust Firewall Service (Axum + LiteSVM, Signer 2)
    participant DB as Supabase PostgreSQL
    participant Solana as Solana Devnet (spendguard-guard + SPL Memo)
    participant TG as Telegram Bot & Solana Blinks

    Agent->>NextAPI: POST intent, vendor_address, amount_usdc, gl_code, partial_tx
    NextAPI->>RustFW: Forward payload untuk Pre-Execution Inspection
    RustFW->>DB: Baca AgentPolicy (spendguard-agent-01), Velocity 60s, Vendor Whitelist & CoA
    RustFW->>RustFW: Jalankan LiteSVM Simulation (Cek Net Balance Diff & CPI Tree)

    alt Zone 3: Hard-Block (Amount > $200 | Velocity > 5/min | Malicious CPI | Diff Mismatch)
        RustFW->>Solana: Eksekusi on-chain instruction `emergency_freeze`
        RustFW->>DB: Set agent.is_frozen = true & simpan log status = HARD_BLOCK
        RustFW->>TG: Kirim Alert Darurat Kill-Switch Activated
        RustFW-->>NextAPI: Return 403 HARD_BLOCK + Kill-Switch Triggered
    else Zone 2: Soft-Block ($10-$200 | UNWHITELISTED_VENDOR | UNAUTHORIZED_GL_CODE)
        RustFW->>DB: Simpan Unapproved Voucher (status = SOFT_BLOCK, expires_at = +600s, clearing = 2010)
        RustFW->>TG: Kirim Pesan Telegram Inline Buttons + Link Solana Blink (/api/actions/approve/[id])
        RustFW-->>NextAPI: Return 202 SOFT_BLOCK (Waiting CFO Approval, TTL 10m)
    else Zone 1: Auto-Approve (< $10 & Whitelisted Vendor & Allowed GL Code)
        RustFW->>RustFW: Inject SPL Memo JSON {"v":1,"ag":...,"vn":...,"cat":...,"ih":...} & Co-Sign (Signer 2)
        RustFW->>Solana: Broadcast 2-of-2 Signed Transaction
        Solana-->>RustFW: Return Confirmed Signature
        RustFW->>DB: Update status = APPROVED & Post 2-Row Double-Entry Journal (Debit 6xxx / Credit 1010)
        RustFW-->>NextAPI: Return 200 APPROVED + Signature + Journal ID
    end
```

---

### 3.4 Alur 4: Penanganan Zone 2 Soft-Block (Two-Stage Accounting & Dual-Channel Approval)

Transaksi masuk ke `SOFT_BLOCK` karena salah satu dari 3 alasan spesifik:
1. `SOFT_BLOCK: AMOUNT_THRESHOLD` (Nominal antara \$10.00 hingga \$200.00 USD pada vendor dan GL code yang valid).
2. `SOFT_BLOCK: UNWHITELISTED_VENDOR` (Alamat wallet penerima belum ada di tabel `vendor_whitelist`).
3. `SOFT_BLOCK: UNAUTHORIZED_GL_CODE` (Vendor terdaftar memiliki `gl_code` yang tidak termasuk dalam `allowed_gl_codes` milik `spendguard-agent-01`, contoh: agen `CC-ENG` mencoba membayar vendor marketing ber-kode `6140`).

#### Status Akuntansi Tahap 1 (Pre-Approval Subledger — Unapproved Voucher / Off-GL Commitment):
- Kartu transaksi muncul di panel **Approval Queue (Unapproved Vouchers)** dengan penanda waktu hitung mundur **10:00 menit (600 detik)**.
- Ditampilkan sebagai **Unapproved Voucher / Off-GL Commitment** dengan referensi tag `2010 - Pending Agent Disbursements (Clearing)` (berfungsi semata-mata sebagai *Encumbrance Tag* di luar neraca karena belum ada persetujuan maupun perpindahan kontrol aset).
- Nilai transaksi ditambahkan ke metrik **Pending Commitments (\$X)** di Top Bar.
- **Belum ada baris yang diposting ke General Ledger maupun file CSV.**

#### Pilihan Tindakan CFO (Melalui Dashboard UI, Telegram Bot 1-Klik, atau Solana Blink):
1. **Kasus A: Vendor Sudah Terdaftar (`AMOUNT_THRESHOLD` atau `UNAUTHORIZED_GL_CODE`)**
   - **Approve**: CFO mengizinkan pengeluaran. Rust Firewall mengambil *recent blockhash* terbaru, menyisipkan SPL Memo JSON, membubuhkan tanda tangan Co-Signer (Signer 2), dan mengirim transaksi ke Solana Devnet. Setelah *settled*, sistem memposting jurnal *Double-Entry* ke General Ledger menggunakan `gl_code` vendor tersebut.
2. **Kasus B: Vendor Belum Terdaftar (`UNWHITELISTED_VENDOR`)**
   - **Opsi 1: `Approve Once` (Fallback ke `6199`)**:
     - Mengizinkan transaksi ini **satu kali saja** tanpa menambahkan alamat tersebut ke daftar `vendor_whitelist` permanen.
     - Payload SPL Memo dan jurnal General Ledger secara otomatis dipetakan ke akun fallback **`6199 - Uncategorized Operational Expense (CC-GEN)`**.
   - **Opsi 2: `Approve & Whitelist Vendor`**:
     - CFO memilih `GL Code` untuk vendor baru tersebut (misal `6110`, `6120`, atau `6130`), mendaftarkan vendor ke tabel `vendor_whitelist`, mengeksekusi transaksi on-chain, dan memposting jurnal ke `GL Code` yang dipilih.
3. **Penolakan atau Pembekuan**:
   - **Reject**: Mengubah status voucher menjadi `REJECTED`, mengurangi saldo **Pending Commitments (\$X)** di Top Bar, dan tidak memposting apa pun ke General Ledger.
   - **Reject & Freeze**: Membatalkan voucher sekaligus mengeksekusi `emergency_freeze` on-chain dan mengunci agen.
4. **Kedaluwarsa Otomatis (TTL 600 Detik Habis)**:
   - Jika tidak ada respons CFO dalam 10 menit, status voucher otomatis berubah menjadi `EXPIRED`, nilai komitmen dilepas dari Top Bar, dan tombol Approve dinonaktifkan.

---

### 3.5 Alur 5: Zone 3 Hard-Block, Emergency Kill-Switch & Pemulihan (Unfreeze)
1. **Pemicu Otomatis**:
   - Saat Simulator atau API mengirimkan transaksi > \$200.00, memicu > 5 transaksi dalam 60 detik, atau menyisipkan instruksi pengurasan dompet (*Prompt Injection*), Rust Firewall langsung memicu **Hard-Block**.
2. **Eksekusi Kill-Switch**:
   - Rust Firewall memanggil instruksi `emergency_freeze` pada smart contract Anchor `spendguard-guard` di Solana Devnet.
   - Status `spendguard-agent-01` di Top Bar berubah menjadi **`FROZEN`** (indikator merah).
   - Tombol pengiriman transaksi di Agent Simulator terkunci dan setiap panggilan ke `/api/v1/firewall/execute` langsung ditolak dengan kode `423 AGENT_FROZEN`.
3. **Alur Pemulihan (Unfreeze oleh CFO)**:
   - CFO memeriksa log penyebab blokir di Live Firewall Feed.
   - CFO menekan tombol **Unfreeze Agent** di Top Bar.
   - Sistem memanggil instruksi `unfreeze_agent` di smart contract `spendguard-guard`, mereset penghitung velocity, dan mengembalikan status `spendguard-agent-01` menjadi `ACTIVE`.

---

### 3.6 Alur 6: Pembukuan General Ledger & 1-Click Export
1. Setiap kali transaksi berstatus `APPROVED` (Settled On-Chain / `confirmed`), panel bawah **General Ledger** otomatis bertambah (melalui Supabase Realtime) dengan pasangan jurnal *Double-Entry* seimbang dalam *single functional currency* (USDC/USD):
   - **Baris 1 (DEBIT)**: Akun Beban (`6110`–`6199`), menampilkan `Cost_Center` (`CC-ENG`, `CC-AI`, `CC-GEN`, dll.), jumlah di kolom `Debit_USDC`, dan `$0.00` di kolom `Credit_USDC`.
   - **Baris 2 (CREDIT)**: `1010 - Solana Treasury Vault (USDC)`, menampilkan `$0.00` di kolom `Debit_USDC`, dan jumlah yang sama di kolom `Credit_USDC`.
   - **Metadata Audit Biaya Gas (`gas_fee_sol`)**: Biaya *network fee* aktual (diambil dari `meta.fee / 1e9` setelah transaksi Devnet `confirmed`) disimpan dan ditampilkan di kolom metadata audit `gas_fee_sol` tanpa dicampur ke kolom `Debit_USDC`/`Credit_USDC` demi menjaga aturan *single functional currency*. (Akun `6150` dan `1020` tetap ada di Master CoA untuk pantauan Top Bar dan Phase 2 Production Accounting).
2. **Verifikasi Bukti Kriptografis**:
   - Setiap entri menampilkan `Memo_Hash` (`ih` / SHA-256 intent hash) yang jika diklik menampilkan pop-over teks prompt/intent asli AI Agent beserta hasil verifikasi hash SHA-256.
   - Tautan **Solscan_URL** membuka halaman transaksi Solana Devnet (`https://solscan.io/tx/<signature>?cluster=devnet`) tempat auditor dapat melihat langsung JSON SPL Memo on-chain.
3. **1-Click Export**:
   - CFO menekan tombol **Export CSV (Audit Ready)**, **Export QuickBooks**, atau **Export Xero**.
   - Browser langsung mengunduh file dengan header kanonis:
     `Journal_ID,Timestamp,Agent,Cost_Center,Vendor,GL_Code,Account_Name,Debit_USDC,Credit_USDC,Memo_Hash,Solscan_URL`

---

## 4. Matriks State Transaksi (`transactions_ledger.status`)

| Status | Deskripsi | Masuk ke Pending Commitments (`2010`)? | Masuk ke General Ledger Final? | Transisi Selanjutnya yang Valid |
| :--- | :--- | :---: | :---: | :--- |
| `SIMULATING` | Sedang dievaluasi oleh Rust Firewall & LiteSVM | Tidak | Tidak | `APPROVED`, `SOFT_BLOCK`, `HARD_BLOCK` |
| `SOFT_BLOCK` | Menunggu keputusan CFO (TTL 600 detik) | **Ya** | **Tidak** | `APPROVED`, `REJECTED`, `EXPIRED`, `HARD_BLOCK` (via Reject & Freeze) |
| `APPROVED` | Telah ditandatangani 2-of-2 & konfirmasi on-chain | Tidak | **Ya (2 Baris Double-Entry)** | *(Terminal State)* |
| `REJECTED` | Ditolak oleh CFO di UI atau Telegram | Tidak | **Tidak** | *(Terminal State)* |
| `EXPIRED` | Melewati batas waktu 10 menit (600 detik) tanpa aksi | Tidak | **Tidak** | *(Terminal State)* |
| `HARD_BLOCK` | Diblokir permanen oleh Zone 3 & memicu Kill-Switch | Tidak | **Tidak** | *(Terminal State)* |

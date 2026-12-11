# PakKom Exambro V28.5 — checkpoint development

Tanggal 11 Desember 2026. Branch `v28.5-offline-protection`. Baseline terverifikasi `c836887fcbb537bb649b89f7e55bb63f44a84d44`, GitHub Actions [48758411794](https://github.com/komarudingalasta/pakkom-exambro/actions/runs/48758411794) sukses.

**Status rilis BLOCKED.** Release Candidate menunggu penyelesaian dan verifikasi semua gate. Publikasi produksi membutuhkan persetujuan.

## Catatan perubahan

- Operasi reset Firebase memiliki ID idempoten dan lock per UID. Respons membedakan sandi yang terkonfirmasi berubah, operasi tertunda, dan reset lengkap. Audit tidak berisi sandi. Operasi yang responsnya hilang menahan lock dan tidak mengulang penulisan ke Firebase Auth. Reset akun lama menghapus plaintext yang terkait dan memperbarui hash serta metadata dalam satu transaksi.
- Draft final dipertahankan. Saat jadwal dimuat kembali, aplikasi membandingkan ID dan jawaban dengan snapshot server sebelum mengonfirmasi penerimaan. Snapshot atau revision yang bertentangan tetap tersedia untuk pemeriksaan. Ekspor lokal menyertakan ID sesi, ID submit, dan revision.
- Rules kandidat membatasi finalisasi setelah batas waktu pada peserta yang masih berhak dan jawaban yang sudah tersimpan. Rekap admin yang ada kini membaca status sesi internal terverifikasi. Rules produksi berada di luar checkpoint ini.
- Edge Function reset versi 2 terpasang di `pakkom-exambro-dev`. Runtime menjawab `POST 503 DISABLED`. Deno lokal memakai emulator dengan transport bawaan. Konfigurasi cloud memilih REST dan masih memerlukan smoke test dengan kredensial development.

## QA terisolasi

| Pemeriksaan | Status | Hasil |
| --- | --- | --- |
| Syntax JavaScript, tipe Deno, dan IndexedDB | PASS | Store memeriksa konflik revision, konkurensi, isolasi UID, dan snapshot terkunci. |
| Reset Firebase emulator | PASS | Login dengan sandi lama ditolak, sandi baru diterima. Replay dan reset terpisah langsung sesudahnya tidak mengubah sandi. Audit, role, origin, mapping, dan rate limit diperiksa. |
| Rules kandidat emulator | PASS | Isolasi sesi, kerahasiaan kunci internal, revision, penguncian final, dan batas waktu diperiksa. |
| Kapasitas Firestore emulator | PASS | 147 dari 147 snapshot sesuai dengan satu ID dan revision akhir per sesi. |
| Runner browser GitHub Actions | FAIL pada run awal | Run 48763538334 gagal saat instalasi karena Ubuntu 26.04 tidak didukung oleh Playwright 1.59.1. Job browser dipatok ke Ubuntu 24.04. |
| Chromium dan WebKit | PASS | Desktop dan mobile simulasi lulus login admin/siswa, simpan offline, muat ulang setelah reconnect, finalisasi, pemulihan setelah respons submit hilang pada mobile, dan rekap admin. |
| PIN, mode legacy, aturan akses penuh | BLOCKED | PIN masih diproses di klien. Akses baca legacy terhadap profil, upaya, hasil, dan rahasia ujian masih perlu dibatasi sekaligus menjaga akses akun lama. |
| Boot saat offline penuh dan perangkat fisik | NOT TESTED | Aplikasi masih memerlukan verifikasi sesi online setelah boot. Android dan iPhone fisik belum diuji. |
| Backup Supabase dan rekonsiliasi admin | BLOCKED | Tabel development tersedia dengan RLS. Pemeriksaan grant mengonfirmasi role anon dan authenticated tidak dapat membaca atau menyisipkan data dan service_role tidak dapat menimpa jawaban. Endpoint backup dan rekonsiliasi masih perlu diimplementasikan. |
| Reset Firebase melalui Supabase Edge | BLOCKED | Runtime terverifikasi dalam mode nonaktif. Integrasi Firebase cloud membutuhkan konfigurasi development. |

### Kapasitas

| Siswa | Snapshot terverifikasi | P95 alur emulator | Write sesi | Read eksplisit |
| ---: | ---: | ---: | ---: | ---: |
| 1 | 1 | 700 ms | 3 | 4 |
| 10 | 10 | 1.210 ms | 30 | 40 |
| 36 | 36 | 3.695 ms | 108 | 144 |
| 100 | 100 | 6.543 ms | 300 | 400 |

Alur mengukur pembuatan sesi, satu autosave, finalisasi, replay finalisasi, dan verifikasi. Jumlah percobaan transaksi sama dengan jumlah transaksi yang diminta, tiga per peserta. Pembacaan rules, branding, jadwal, soal, login, dan aktivitas dashboard berada di luar angka ini. Simulasi memakai nol operasi Supabase. Penggunaan kuota produksi dan kapasitas backup belum terukur.

### Perintah QA

```sh
node --check app.js
node --check offline-draft-store.js
node tests/offline-draft-store.test.cjs
deno check supabase/functions/reset-student-password/index.ts tests/reset-emulator.test.ts
npx firebase emulators:exec --only auth,firestore --project demo-pakkom-v285 --config firebase.v285.test.json 'node --test --test-concurrency=1 tests/firestore-v285.test.cjs tests/firestore-capacity.test.cjs && deno test -A tests/reset-emulator.test.ts'
npx firebase emulators:exec --only auth,firestore --project demo-pakkom-v285 --config firebase.v285.test.json 'node --test tests/browser-v285.test.cjs'
```

## Konfigurasi reset development

1. Di Supabase Dashboard buka proyek `rfqnbeavnxfmmwuclcqn`, lalu **Edge Functions → Secrets**. Gunakan kredensial admin untuk proyek Firebase development yang sudah ada dan diizinkan untuk pengujian. Akun layanan memerlukan izin untuk membaca akun, mengubah sandi dan mencabut sesi, serta membaca dan menulis dokumen Firestore yang digunakan fungsi.
2. Atur `EXAMBRO_FIREBASE_PROJECT_ID` ke ID proyek tersebut, `EXAMBRO_FIREBASE_SERVICE_ACCOUNT` ke seluruh JSON akun layanan di Secrets, dan `EXAMBRO_ALLOWED_ORIGIN` ke origin HTTPS frontend development persis seperti yang terlihat di browser, tanpa garis miring akhir. Simpan JSON hanya di pengelola rahasia.
3. Pastikan Firebase frontend memakai proyek development yang sama. Di konfigurasi frontend development, atur `window.PAKKOM_RESET_ENDPOINT` ke `https://rfqnbeavnxfmmwuclcqn.supabase.co/functions/v1/reset-student-password`. Gateway Supabase meneruskan token agar handler bisa memverifikasi Firebase ID token dan akses admin.
4. Saat siap menguji dengan akun sintetis, ubah `EXAMBRO_RESET_ENABLED` menjadi `true`. Uji origin yang diizinkan, login dengan sandi lama dan baru, serta penolakan untuk siswa. Jika audit masih `pending` atau `changed`, periksa operasi dan akses akun sebelum mengulang reset.

## Rollback development

Setel `EXAMBRO_RESET_ENABLED=false` dan hapus konfigurasi endpoint frontend development untuk menghentikan reset Firebase dari aplikasi. Untuk rollback kode, terapkan `git revert` pada commit checkpoint perubahan di branch development dan jalankan QA lagi. Simpan draft IndexedDB dan audit. Rollback kode tidak mengembalikan sandi akun yang sudah berubah.

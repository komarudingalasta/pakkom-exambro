# Perlindungan jawaban internal

Audit terhadap basis 2c61de2, main 852ba4a, v28.5-offline-protection 2731072 dan v28.6-flexible-timer a6896a8. Runner terverifikasi pada basis sudah memakai IndexedDB dengan kunci UID, ujian dan waktu mulai, transaksi Firestore, pembandingan isi jawaban, ekspor JSON terkunci dan pemeriksaan tanda terima. Cabang lama memuat prototipe timer global dan fixture aturan terpisah. Tidak ada penggabungan cabang lama.

Jika server sudah menerima A dan siswa mengetik B saat balasan A tertunda, draft B sekarang menyimpan perubahan A yang sedang dikirim. Setelah buka ulang, hanya kecocokan seluruh snapshot server dengan hasil A yang mengizinkan pemulihan perubahan lanjutan melalui jalur ini. Konflik jawaban tetap memerlukan pengawas. Jika siswa mengunci saat autosave berjalan, setelah autosave berhasil runner langsung mengirim snapshot akhir. Tidak ada penambahan operasi Firestore reguler atau timer global.

## Bukti pengujian

Jalankan `node --check app.js` dan `CHROMIUM_PATH=/usr/bin/chromium node tests/offline-recovery.test.cjs` dengan Playwright. Keduanya lulus lokal. Satu skenario Chromium memakai IndexedDB asli dengan fungsi runner dari app.js dan layanan Firestore sintetis. Skenario mencakup muat ulang setelah kehilangan konfirmasi, konflik server, klik kirim berulang selama autosave, satu pembaruan final, penolakan revisi lama dan penolakan perubahan jawaban terkunci.

## Batas rilis

- Pembukaan ulang memerlukan autentikasi, akses server dan soal yang masih diizinkan. Tidak ada cache soal untuk membuka ulang sepenuhnya offline.
- Rules di repository membatasi perubahan jawaban di luar jadwal. Koneksi yang kembali terlambat dapat memerlukan ekspor JSON untuk pengawas. Lindungi file ini sebagai data siswa.
- Runner awal tidak memuat integrasi Supabase. Jangan mengunggah data ke endpoint tanpa verifikasi identitas, kontrol akses, retensi dan prosedur rekonsiliasi. Ekspor lokal belum memenuhi gate Supabase.
- Belum menguji perangkat fisik, penghapusan penyimpanan OS, beban 60 perangkat, kegagalan nyata Firestore, pemulihan setelah tenggat atau Safari dalam pengujian ini.

## Kandidat Supabase, nonaktif secara bawaan

Audit skema dari `origin/v28.5-offline-protection:supabase/schema/exambro-emergency-submissions.sql`. Kandidat ini hanya menyiapkan klien. Tidak ada deployment atau operasi database. Jangan aktifkan hingga semua syarat berikut diuji.

1. Muat `emergency-backup.js` sebelum app.js. Biarkan `PakKomEmergencyConfig` tidak terdefinisi. Hanya setelah backend lolos pengujian, konfigurasi tepercaya menyediakan `enabled: true`, `publicKey` JWK publik RSA minimal 2048 bit serta `getGrant(uid,examId,sessionId)` yang membaca token sesi bertanda tangan dari penyimpanan lokal terisolasi per sesi.
2. Saat Firestore sehat, penerbit tepercaya memverifikasi token Firebase nonanonim, kepemilikan sesi, identitas aktif dan jadwal menurut waktu server sebelum menerbitkan JWS RS256. Klaim wajib meliputi `iss=pakkom-session-v1`, `aud` berupa URL fungsi tetap dalam modul, `sub` UID Firebase, `student_id`, `exam_id`, `session_id` dari startedAt dan `nbf`, `exp` dalam detik Unix. Jangan menyimpan kunci privat atau service role di browser. Pemeriksaan lokal hanya penyaring awal. Waktu perangkat yang keliru bisa menggagalkan cadangan.
3. Fungsi `exambro-emergency` wajib memverifikasi ulang JWS memakai kunci tepercaya, waktu server dan seluruh klaim, serta memverifikasi Firebase ID token di Authorization terhadap project, issuer, audience, masa berlaku, penyedia dan UID. Tangani CORS dengan daftar origin terbatas, pembatasan laju server dan batas ukuran payload. Tolak field tambahan. Jangan percaya alasan kegagalan, waktu atau jawaban dari klien sebagai bukti.
4. POST JSON `{version:1,reason,submission}` membawa tepat kolom INSERT skema lama. Header X-Session-Grant memuat JWS. Hanya final terkunci dengan kegagalan Firestore unavailable atau resource-exhausted yang memicu klien. Jangan menimpa baris sebelumnya. Untuk pengulangan identik kembalikan respons sukses yang sama `{submission_id,status:"pending"}`. Tolak konten berbeda untuk UUID atau sesi yang sama. Jangan otomatis mempromosikan cadangan menjadi hasil resmi. Tetapkan retensi, audit dan rekonsiliasi pengawas. Nilai server_revision saat ini 0 dan bukan bukti urutan tulis.
5. IndexedDB dan retry Firestore tetap berjalan. Cadangan menunggu pemeriksaan walau fungsi mengonfirmasi penerimaan. Jika tidak ada koneksi, token gagal, ukuran jsonb berpotensi melampaui 262144 byte, atau fungsi tidak dapat diakses, pertahankan draft dan gunakan ekspor pengawas.

`node tests/offline-emergency.test.cjs` menguji pembatasan klien, kunci RSA sintetis dan fetch tiruan. Belum ada pengujian backend, otorisasi produksi atau bukti penyimpanan Supabase.

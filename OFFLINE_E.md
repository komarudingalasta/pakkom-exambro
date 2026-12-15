# Perlindungan jawaban internal

Audit terhadap basis 2c61de2, main 852ba4a, v28.5-offline-protection 2731072 dan v28.6-flexible-timer a6896a8. Runner terverifikasi pada basis sudah memakai IndexedDB dengan kunci UID, ujian dan waktu mulai, transaksi Firestore, pembandingan isi jawaban, ekspor JSON terkunci dan pemeriksaan tanda terima. Cabang lama memuat prototipe timer global dan fixture aturan terpisah. Tidak ada penggabungan cabang lama.

Jika server sudah menerima A dan siswa mengetik B saat balasan A tertunda, draft B sekarang menyimpan perubahan A yang sedang dikirim. Setelah buka ulang, hanya kecocokan seluruh snapshot server dengan hasil A yang mengizinkan pemulihan perubahan lanjutan melalui jalur ini. Konflik jawaban tetap memerlukan pengawas. Jika siswa mengunci saat autosave berjalan, setelah autosave berhasil runner langsung mengirim snapshot akhir. Tidak ada penambahan operasi Firestore reguler atau timer global.

## Bukti pengujian

Jalankan `node --check app.js` dan `CHROMIUM_PATH=/usr/bin/chromium node tests/offline-recovery.test.cjs` dengan Playwright. Keduanya lulus lokal. Satu skenario Chromium memakai IndexedDB asli dengan fungsi runner dari app.js dan layanan Firestore sintetis. Skenario mencakup muat ulang setelah kehilangan konfirmasi, konflik server, klik kirim berulang selama autosave, satu pembaruan final, penolakan revisi lama dan penolakan perubahan jawaban terkunci.

## Batas rilis

- Pembukaan ulang memerlukan autentikasi, akses server dan soal yang masih diizinkan. Tidak ada cache soal untuk membuka ulang sepenuhnya offline.
- Rules di repository membatasi perubahan jawaban di luar jadwal. Koneksi yang kembali terlambat dapat memerlukan ekspor JSON untuk pengawas. Lindungi file ini sebagai data siswa.
- Tidak ditemukan integrasi Supabase di runner ini. Jangan mengunggah data ke endpoint tanpa verifikasi identitas, kontrol akses, retensi dan prosedur rekonsiliasi. Ekspor lokal belum memenuhi gate Supabase.
- Belum menguji perangkat fisik, penghapusan penyimpanan OS, beban 60 perangkat, kegagalan nyata Firestore, pemulihan setelah tenggat atau Safari dalam pengujian ini.

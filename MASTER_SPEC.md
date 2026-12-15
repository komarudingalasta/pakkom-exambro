# Spesifikasi kandidat V28.8 dan V5.5

Firebase Auth dan Firestore tetap utama. Supabase hanya untuk salinan akhir saat kuota habis atau layanan Firestore tidak tersedia. Tidak ada migrasi, timer global baru, perubahan layanan berbayar atau otomatisasi produksi.

Kontrak kedua aplikasi ada di APK_INTEGRATION.md. Ujian internal harus mempertahankan draft IndexedDB per UID, ujian dan sesi, membandingkan snapshot saat transaksi, mengunci jawaban akhir dan menunggu konfirmasi Firestore. Target minimum 60 siswa serentak. Kriteria rilis dan pemulihan ada di RELEASE_CHECKLIST.md.

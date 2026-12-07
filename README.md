# PakKom Exambro V20.1.2 — Clean & Stable Edition

Aplikasi ujian eksternal berbasis GitHub Pages dan Firebase. Builder internal masih tahap penyusunan soal, belum mendukung pengerjaan siswa.

## Instalasi
Upload file aplikasi ke root repository GitHub Pages. Pertahankan config.js produksi jika berbeda. Firestore rules tidak berubah dari V20.1.1. Jangan hapus data Firebase. Hapus README*.txt lama secara manual dari GitHub; upload ZIP yang diekstrak tidak menghapus file lama.

## File
- index.html, app.js, style.css: aplikasi utama
- config.js: konfigurasi Firebase
- builder.html, builder-v20.js, builder-v20.css: builder
- firestore.rules: aturan database
- GoogleAppsScript-QuestionMedia.gs: media soal
- CHANGELOG.md: arsip catatan versi

## Verifikasi
Uji tambah/edit jadwal lintas hari, mode blocked/limited/allowed, refresh siswa, serta status admin pada akun uji sebelum ujian nyata. Pemeriksaan sintaks bukan pengujian Firebase langsung. Rules lama masih memiliki keterbatasan isolasi data siswa dan penguncian lintas UID; browser bukan kiosk yang tidak dapat dilewati.

V20.2: menu Rekap Tugas & Catatan. Publish firestore.rules sebelum menggunakan.

V21.0: upload files to existing repository; preserve production config.js. Publish updated firestore.rules to restore internal builder permissions. Recap creation returns to list; choose Isi / lihat nilai to assess. Internal student runner is not included. Existing legacy authentication/security limitations remain. Test with a trial account before production use.

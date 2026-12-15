# QA beban lokal dan estimasi biaya operasi

Basis Web 2c61de2. Node 24.22.3, Chromium 156.0.8078.79 (Debian), Playwright 1.62.1. Jalankan dari root dengan Playwright tersedia di jalur modul Node. Hapus variabel CHROMIUM_PATH bila menggunakan Chromium bawaan Playwright.

```sh
for f in *.js; do node --check "$f" || exit 1; done
node tests/apk-access-code.test.cjs
CHROMIUM_PATH=/usr/bin/chromium node tests/load-drafts.test.cjs
```

Sintaks JS root lulus. Empat tes kode akses lulus. Simulasi IndexedDB lulus satu kali dengan 60 identitas sintetis dalam satu halaman offline. Semua permintaan halaman dicegat oleh Playwright. Sebanyak 2.400 simpan jawaban menghasilkan p95 310,4 ms per operasi termasuk antrean pada satu object store bersama. Fase tulis dan konflik selesai dalam 6,706 detik. Sampel heap JS Chromium pada akhir fase sebesar 6.050.426 byte merupakan estimasi, bukan puncak memori atau RSS. Lama keseluruhan tes 14,29 detik.

Untuk setiap identitas, dua penulisan final lokal bersaing pada revisi sama dan hanya satu berhasil. Upaya membuka kunci, mengganti jawaban, serta mengganti ID pengiriman ditolak. Setelah halaman ditutup dan dibuka kembali pada konteks browser yang sama, seluruh 60 rekaman pada revisi 41 cocok hingga tiap jawaban. Tes ini tidak menguji pengiriman final ke server, kehilangan daya, penghapusan data oleh OS atau 60 perangkat fisik.

## Proyeksi Firestore internal

Di app.js fungsi sync membaca satu dokumen sesi dengan transaksi dan memperbaruinya jika ada perubahan atau final baru. Interval normal 120–150 detik. Untuk ujian 60 menit terus aktif dengan jawaban berubah setiap interval, tanpa reconnect dan tanpa retry, anggaran konservatif 30 sinkronisasi + 1 final per siswa menghasilkan 60 × 31 = 1.860 baca dan 1.860 tulis. Interval kosong dilewati. Final ulang yang sudah cocok tetap membaca sesi. Reconnect dengan perubahan dapat langsung memulai transaksi tambahan.

Dibandingkan kuota gratis standar [Firestore](https://firebase.google.com/docs/firestore/quotas) 50.000 baca dan 20.000 tulis per hari, bagian ini sendiri menggunakan sekitar 3,72% dan 9,3%. Dashboard juga mengambil satu dokumen status per ujian internal per siswa terautentikasi setiap pemuatan, sehingga 10 ujian × 60 siswa menambah 600 baca per pemuatan bersama. Belum termasuk soal, inisialisasi sesi, autentikasi dan kode akses, dependensi Rules, percobaan transaksi ulang, listener, trafik lain atau bandwidth. Identitas baru dapat menambah beban gate tanpa batas agregat yang terbukti.

Gate kapasitas server tetap terbuka. Jalankan beban sesi lengkap pada emulator dengan Rules final, ukur percobaan ulang dan lonjakan 60 final bersamaan, lalu cocokkan estimasi dengan sisa kuota proyek dan jumlah sesi harian sebelum rilis. Jangan uji massal pada produksi.

## Tambahan simulasi Firestore Emulator

Dengan emulator lokal khusus uji aktif, firebase 11.10.0 dan @firebase/rules-unit-testing tersedia, jalankan dari root. Gunakan port emulator sendiri. Pengujian memuat kandidat Rules untuk proyek demo-pakkom-load.

```sh
FIRESTORE_EMULATOR_HOST=127.0.0.1:8117 node tests/load-firestore.test.cjs
```

Lulus pada kandidat sementara jalur A selama pengembangan. Percobaan awal gagal terhubung sebelum emulator siap. Setelah startup, 60 identitas password sintetis masing-masing memulai sesi, menyimpan jawaban, menyelesaikan dan memeriksa konfirmasi ulang. Akses sesi lain dan penimpaan setelah final ditolak. P95 per gelombang dalam milidetik untuk mulai 13.707, simpan 2.994, final 2.797 dan baca ulang 1.651. Waktu tes total 30 detik. Awal mencakup pembuatan koneksi. Simulasi menggunakan SDK dan transaksi uji, belum mencakup UI atau login aktual. Ulangi pada commit integrasi karena kandidat berubah saat pengembangan. Latensi emulator lokal dan kuota produksi perlu dievaluasi terpisah.

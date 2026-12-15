# Bukti uji integrasi kandidat

Web cbbbf86 [Integration #26](https://github.com/komarudingalasta/pakkom-exambro/actions/runs/49548034444), [Security #19](https://github.com/komarudingalasta/pakkom-exambro/actions/runs/49548028693) dan [Preview #6](https://github.com/komarudingalasta/pakkom-exambro/actions/runs/49548028141) lulus. Preview adalah paket simulasi. Chromium menguji lebar 320, 390, 768 dan 1280 piksel. Safari fisik belum diuji.

- 8 tes kontrak dan portal simulasi serta 2 tes klien cadangan sintetis lulus. Dashboard Chromium dengan Firebase tiruan berhasil membuat, menyalin, mematikan dan mengaktifkan kode.
- 7 tes Rules lulus lokal secara serial. Portal Chromium dengan Firebase Auth dan Firestore Emulator menerima MTK926 serta menolak OFF123, EXP123, FUT123 dan UNK123 tanpa mengembalikan URL. SDK lokal 11.10.0 menggantikan CDN 10.14.1 di tes ini. Uji memeriksa respons native, tanpa menjalankan WebView Android.
- Chromium dengan IndexedDB nyata dan Firestore tiruan lulus pemulihan ACK hilang, edit berikutnya, konflik, final selama autosave dan klik ganda. Pengukuran integrasi awal 60 siswa pada satu browser menghasilkan 2.400 tulis, p95 204 ms dan heap sampel 6.796.918 byte. Bukan ukuran memori total.
- Uji ulang kandidat Rules terintegrasi memakai 60 sesi paralel Firestore Emulator lulus. P95 mulai 8.046 ms, simpan 3.080 ms, final 2.364 ms, baca ulang 2.909 ms. Pengujian lokal tidak menentukan kapasitas atau kuota produksi. Lihat PERFORMANCE_F.md.

## Reproduksi portal tambahan

Gunakan emulator khusus demo-pakkom-apk dengan Auth di 9199 dan Firestore di 8181, tanpa pengujian Rules lain bersamaan. Tes memasang kandidat Rules dan menambah pengguna sintetis. Jalankan dari root Web pada lingkungan uji terpisah.

```sh
npm install --no-save --package-lock=false firebase@11.10.0 @firebase/rules-unit-testing@4.0.1 playwright@1.62.1
FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9199 FIRESTORE_EMULATOR_HOST=127.0.0.1:8181 CHROMIUM_PATH=/usr/bin/chromium node tests/portal-emulator.cjs
```

## Android

APK 3b4d2ba [build #17](https://github.com/komarudingalasta/pakom-exambro-apk/actions/runs/49547818236) lulus termasuk ExamNavigationTest, SessionPinTest, unzip, apksigner v2 dan aapt. [Artifact debug](https://github.com/komarudingalasta/pakom-exambro-apk/actions/runs/49547818236/artifacts/16882913570) id.pakkom.exambro, versionCode 550, versionName 5.5.0-rc1. SHA-256 APK sesuai log CI `6bc9c951e0aa48e567427105ec1c947509797dc8ce45c875a38986dc824dd014`. Nama workflow yang terlihat di GitHub masih memuat versi lama. Belum ada pengujian perangkat atau penandatanganan rilis.

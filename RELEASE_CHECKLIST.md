# Keputusan rilis • tahan

- [x] Simpan riwayat Git main menggunakan git bundle dan periksa dengan git bundle verify. Baseline Web 852ba4a dan Android e8a4c14. Ini hanya backup source.
- [x] Verifikasi kontrak, uji emulator, simulasikan draft dan sesi 60 siswa, periksa artifact debug.
- [ ] Bandingkan konfigurasi Firebase dan Rules yang benar-benar terpasang. Cadangkan konfigurasi, Rules dan data sesuai kebijakan sekolah sebelum deployment.
- [ ] Selesaikan konflik Rules ketat dengan login lama, registrasi, kueri siswa, akses ujian eksternal dan nilai. Uji seluruh peran di staging. Audit rahasia ujian, kredensial lama, data publik dan kuota. Jangan menerapkan fixture.
- [ ] Verifikasi backup darurat dengan penerbit tepercaya, endpoint idempoten, retensi dan rekonsiliasi. Uji pemulihan setelah tenggat dan kehilangan koneksi sebelum aplikasi ditutup. Tinjau Flexible Exam Engine secara terpisah.
- [ ] Tetapkan ambang latensi dan anggaran harian, uji ulang 60 perangkat di staging terisolasi. Periksa Safari iPhone dan Android fisik termasuk login, tiga mode, penguncian, tombol kembali, rotasi, restart, hilang jaringan, batal dan keluar pengawas. Pastikan pengawas hadir saat setup PIN. Tentukan prosedur PIN hilang dan upgrade tanpa sesi aktif.
- [ ] Setelah semua gate lulus, buat APK release bertanda tangan dengan kunci yang sah, uji kompatibilitas instalasi dan upgrade, rilis portal dahulu lalu APK, verifikasi smoke test.

## Rollback

Hentikan distribusi APK dan pembuatan kode. Lindungi draft dan jangan hapus storage perangkat. Selesaikan ekspor pengawas sebelum mengganti versi. Pulihkan Web dari commit produksi terakhir yang diverifikasi lewat revert yang ditinjau. Jika Rules pernah berubah, pulihkan hanya salinan yang sudah diperiksa keamanannya. Hindari membuka ulang akses anonim sensitif. Untuk Android gunakan build pemulihan dengan tanda tangan sama dan versionCode lebih tinggi. Uji login, daftar ujian, autosave, konfirmasi final dan rekonsiliasi sebelum membuka kembali akses.

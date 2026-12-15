# Status integrasi

Kandidat Web v28.7-apk-integration cbbbf86 dan Android v5.5-web-integration 3b4d2ba berhasil melalui Actions. Keduanya belum Stable. Lihat TEST_REPORT.md untuk cakupan dan RELEASE_CHECKLIST.md untuk syarat yang tersisa.

Temuan awal Web 2c61de2 dan APK d221877. Security QA 49542977972 gagal pada pembacaan setelah serverTimestamp. Emulator dapat membulatkan ke depan. Kandidat mewajibkan waktu tulis server, mempertahankan kedaluwarsa dan cooldown, menghapus perbandingan minimum yang menolak pembacaan sah. Dashboard dipindahkan ke cakupan fungsi autentikasi. Runner Playwright memakai Ubuntu 24.04 setelah kegagalan 49547821403 di 26.04.

Proyek Supabase pakkom-exambro-dev aktif ketika diperiksa. Tabel exambro_emergency_submissions memiliki RLS aktif dan 0 baris. Hanya fungsi reset-student-password terdaftar. Tidak ada penerbit grant atau endpoint cadangan yang terverifikasi. Klien pengiriman tetap mati.

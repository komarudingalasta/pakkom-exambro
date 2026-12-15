# Riwayat PakKom Exambro

## V20.1.2
- Konsolidasi dokumentasi, cache busting, tampilan rentang jadwal, alarm mode bebas, kompatibilitas kode alasan penguncian.
- Rules tidak berubah.

## Arsip catatan versi sebelumnya

### README-V16.4.1.txt

```text
PakKom Exambro V16.4.1 - Class Menu Fix

Perbaikan:
- Mengembalikan fungsi syncClassesFromStudents() yang hilang pada V16.4.
- Kelola Kelas kembali dapat dibuka.
- Saat Kelola Kelas dibuka, classId dari data siswa akan disinkronkan ke koleksi classes.
- Kelas yang belum ada dibuat dengan password default 123456.
- Password kelas tetap dapat dilihat admin melalui classCredentials.
- Edit kelas tetap dapat mengganti nama kelas dan password kelas.
- Cache app.js dinaikkan ke 16.4.1.

Firestore Rules:
- Tidak berubah dari V16.4.
- Jika firestore-v16.4.rules sudah dipublish, tidak perlu publish ulang.
```

### README-V16.4.txt

```text
PakKom Exambro V16.4 - Admin Password View

Perubahan:
- Admin dapat melihat password kelas yang disimpan sejak V16.4.
- Edit kelas termasuk mengganti password kelas.
- Admin dapat melihat password siswa yang dibuat/import/reset oleh admin sejak V16.4.
- Password tetap tidak disimpan plaintext pada students/classes; plaintext admin-only disimpan pada classCredentials/studentCredentials.
- Password lama yang hanya berupa SHA-256 hash tidak dapat dipulihkan. Admin perlu Edit/Reset sekali agar password dapat ditampilkan.
- Jika siswa mengganti sandinya sendiri, admin menampilkan status 'Diubah siswa'; admin dapat Reset Password untuk menetapkan password baru yang kembali dapat dilihat.
- Firestore Rules V16.4 wajib dipublish.
```

### README-V16.5.txt

```text
PakKom Exambro V16.5 - UI/UX Polish

Fokus perubahan:
- Dashboard admin lebih ringan dan rapi.
- Palet warna lebih modern dan tidak terlalu ramai.
- Kelola Kelas: form kiri, daftar kanan pada desktop.
- Kelola Siswa: tambah manual dan upload berdampingan, daftar penuh di bawah.
- Kelola Ujian: editor kiri, daftar ujian kanan pada desktop.
- Tabel admin memiliki header sticky, hover lembut, dan spacing lebih nyaman.
- Tombol sekunder, peringatan, hapus dan nonaktif dibuat lebih tenang agar aksi utama lebih jelas.
- Responsif untuk HP, tablet, dan desktop.
- Tidak mengubah Firestore Rules V16.4.
```

### README-V16.6.1.txt

```text
PakKom Exambro V16.6.1 - Bug Fix

Perbaikan utama:
- Firestore Rules diselaraskan dengan studentCredentials dan classCredentials.
- Ganti sandi siswa mendukung passwordAdminVisible.
- Buka Arsip mengaktifkan kembali ujian.
- Dashboard hanya menampilkan ujian aktif yang belum berakhir sebagai jadwal utama.
- Jumlah peserta hanya menghitung siswa aktif + approved.
- Label versi login diperbarui menjadi V16.6.1.
- Error credential tidak lagi disembunyikan; admin mendapat pesan jika Rules belum dipublish.

PENTING:
Publish firestore.rules V16.6.1 di Firebase setelah upload file GitHub.
```

### README-V16.6.2.txt

```text
PakKom Exambro V16.6.2 - Student Session Fix

BUG DIPERBAIKI:
Siswa dapat logout setelah 60 menit walaupun masih aktif mengerjakan Google Form/Wayground
di dalam iframe. Aktivitas di iframe tidak selalu diterima oleh parent page sehingga sistem
salah menganggap siswa tidak aktif.

PERBAIKAN:
- Auto logout 60 menit dihapus.
- Batas idle di luar ujian menjadi 12 jam.
- Selama ujian aktif/in_progress, idle timeout tidak mengeluarkan siswa.
- Heartbeat lokal sesi berjalan setiap 60 detik selama ujian aktif.
- Heartbeat berhenti saat ujian selesai atau siswa logout.
- Pesan '60 menit tidak ada aktivitas' dihapus.
- Refresh tetap memulihkan attempt ujian yang sama.

FIRESTORE RULES:
Tidak berubah dari V16.6.1.
```

### README-V16.6.3.txt

```text
PakKom Exambro V16.6.3 - Startup Fix

BUG:
V16.6.2 gagal dimuat dengan:
Uncaught ReferenceError: loadActiveExamId is not defined

PENYEBAB:
Fungsi session yang tersedia bernama readActiveExam(), tetapi checkIdle()
secara keliru memanggil loadActiveExamId().

PERBAIKAN:
- loadActiveExamId() diganti menjadi readActiveExam().
- Session heartbeat V16.6.2 tetap dipertahankan.
- Timeout 60 menit tetap dihapus.
- Cache dinaikkan menjadi 16.6.3.

FIRESTORE RULES:
Tidak berubah dari V16.6.1/V16.6.2.
Tidak perlu publish rules ulang.
```

### README-V16.6.txt

```text
PakKom Exambro V16.6 - Responsive Admin UI

Perubahan UI:
- Dashboard admin dibuat lebih ringkas dan modern.
- Kartu Kelas/Siswa/Ujian/Control Center menyerupai mobile control panel.
- Menu tambahan dipisahkan dari statistik utama.
- Kelola Ujian tidak lagi penuh tombol aksi.
- Setiap ujian memakai tombol tiga titik (⋮) untuk Edit, Duplikat, Aktif/Nonaktif, Arsip, dan Hapus.
- Form Tambah Ujian disembunyikan sampai tombol Tambah Ujian ditekan.
- Bottom sheet untuk menu dan aksi di HP.
- Tata letak responsif HP/tablet/desktop.
- Cache app/style/config dinaikkan ke 16.6.0.

Firestore Rules:
- Tidak berubah dari V16.4.
```

### README-V17.0.1.txt

```text
PakKom Exambro V17.0.1 — Kelola Nilai Fix

BUG UTAMA V17.0
Seluruh fungsi fitur V17 (Kelola Nilai, Import Ujian, Nilai Saya) berada setelah penutup IIFE `})();`.
Akibatnya fungsi tersebut berada di luar scope aplikasi dan tidak dapat mengakses db, auth, state,
el(), isAdmin(), pakkomAlert(), dan helper internal lainnya.

PERBAIKAN
- Seluruh modul V17 dipindahkan ke dalam scope aplikasi sebelum `})();`.
- Kelola Nilai dapat membaca ujian, siswa dan examScores.
- Input nilai manual dapat menyimpan.
- Upload nilai Excel/CSV dapat diproses.
- Publish / Draft dapat digunakan.
- Export rekap nilai tetap tersedia.
- Nilai Saya siswa kembali dapat membaca nilai published.
- Hapus ujian juga membersihkan examScores terkait.
- Pesan error penyimpanan nilai dibuat lebih jelas.
- Cache dinaikkan ke V17.0.1.

FIRESTORE RULES
Tidak berubah dari firestore.rules V17.
Jika Rules V17 sudah dipublish, tidak perlu publish ulang.
```

### README-V17.txt

```text
PakKom Exambro V17.0 — Import Ujian & Nilai

BARU:
- Kelola Ujian: download template dan import Excel/CSV.
- Kelola Nilai: pilih ujian, filter kelas, input manual, upload Excel/CSV.
- Import nilai dicocokkan berdasarkan NIS.
- Nilai masuk sebagai Draft; admin dapat Publikasikan/Jadikan Draft.
- Export rekap nilai ke Excel.
- Siswa memiliki menu Nilai Saya dan hanya menampilkan nilai published.
- Nilai disimpan per examId + studentId.

PENTING:
Publish firestore.rules V17 di Firebase karena ada koleksi examScores.

CATATAN KEAMANAN:
Arsitektur login siswa versi Lite masih memakai autentikasi Firebase bersama di sisi aplikasi,
sehingga rules belum dapat membatasi read examScores secara kriptografis ke satu studentId.
UI hanya menampilkan nilai studentId yang sedang login. Untuk privasi nilai tingkat produksi,
versi berikutnya sebaiknya memakai Firebase Auth per siswa / verifikasi server-side.
```

### README-V18.0.2-BUGFIX.txt

```text
PakKom Exambro V18.0.2 — Exam Guard Bug Fix

BUG YANG DIPERBAIKI
1. Pelanggaran kedua dapat berhenti di layar "Mengunci ujian..."
   Penyebab: UI menunggu write Firestore tanpa fallback/time-out yang jelas.
   Perbaikan: layar langsung menjadi "Ujian Dikunci", status disimpan dengan time-out,
   tersedia retry, dan pending lock dipulihkan otomatis saat koneksi kembali/dashboard dibuka.

2. Jumlah pelanggaran sebelumnya hanya mengandalkan localStorage saat resume.
   Sekarang count mengambil nilai maksimum antara localStorage dan Firestore.

3. ACTIVE_EXAM_KEY dapat tertinggal jika ujian dihapus atau siswa tidak lagi berada di kelas peserta.
   Ini dapat membuat sesi dianggap terus aktif. Sekarang key dibersihkan otomatis.

4. Pending lock dipulihkan setelah refresh.
   Siswa tidak dapat kembali masuk ke ujian hanya karena refresh pada saat proses lock belum tersinkron.

CATATAN AUDIT KEAMANAN (BELUM DIUBAH AGAR KOMPATIBILITAS TIDAK RUSAK)
- questionBank saat ini readable oleh semua auth, sehingga jawaban/kunci di dokumen Bank Soal
  belum aman untuk mesin ujian internal.
- examScores juga readable oleh semua auth, termasuk nilai draft.
- examSecrets readable oleh semua auth.
- aturan update students belum mengikat perubahan password ke UID siswa tertentu.
Untuk V18.1 sebaiknya arsitektur autentikasi siswa diperketat sebelum ujian internal diaktifkan.
```

### README-V18.0.3.txt

```text
PakKom Exambro V18.0.3 — Violation Lock + Admin Status Fix

PERBAIKAN UTAMA
1. Pelanggaran kedua tidak lagi berhenti di "Mengunci ujian".
2. Auto-lock memakai update minimal pada examAttempts.
3. Firestore Rules baru secara khusus mengizinkan transisi in_progress -> completed
   untuk completionReason left_exam_twice, autoCompleted=true, violationCount>=2.
4. Jika sinkronisasi gagal, ujian tetap dikunci lokal dan tersedia tombol coba sinkron lagi.
5. Refresh saat pending lock tidak membuka kembali ujian.
6. Jumlah pelanggaran disinkronkan antara localStorage dan Firestore.

STATUS UJIAN OLEH ADMIN
Di Hasil Pengerjaan dan Exam Control Center sekarang admin dapat memilih:
- Belum Ujian / Reset
- Sudah Ujian
- Pelanggaran
- Tidak Ujian

"Sedang Mengerjakan" tetap ditentukan otomatis oleh aktivitas siswa agar status live tidak dapat dipalsukan.

WAJIB:
Publish firestore.rules V18.0.3 di Firebase Console > Firestore Database > Rules.
```

### README-V18.txt

```text
PakKom Exambro V18.0 — Quiz Builder / Bank Soal

FITUR:
- Menu Bank Soal.
- Soal Pilihan Ganda, Benar/Salah, Isian Singkat, Uraian.
- Bobot, mapel, kelas, topik, tingkat kesulitan.
- Edit/hapus soal.
- Gambar soal: Upload ke Google Drive via Apps Script atau tempel URL.
- Browser mengompresi gambar menjadi WebP kualitas 78%, maksimal sisi 1200 px sebelum upload.
- Firestore hanya menyimpan imageUrl, bukan file gambar.
- GoogleAppsScript-QuestionMedia.gs disertakan.

SETUP GAMBAR:
1. Buat folder Drive khusus gambar soal.
2. Buka GoogleAppsScript-QuestionMedia.gs.
3. Ganti DRIVE_FOLDER_ID.
4. Buat project Apps Script, paste file tersebut.
5. Deploy sebagai Web App.
6. Copy URL /exec.
7. Admin > Bank Soal > Media > paste URL > Simpan.

FIRESTORE:
Publish firestore.rules V18 karena ada collection questionBank.

CATATAN:
V18.0 ini membangun Bank Soal/editor/media. Mesin ujian internal yang menyusun soal dari Bank Soal
menjadi paket ujian dapat dilanjutkan pada V18.1 setelah Bank Soal stabil.
```

### README-V19.txt

```text
PakKom Exambro V19.0 — Exam Builder

BARU:
- Menu Buat Ujian Internal.
- Editor kartu ala Google Forms.
- Pilihan Ganda, Multi Jawaban, Benar/Salah, Isian Singkat, Uraian.
- Duplikat, naik/turun urutan, hapus soal.
- Bobot dan wajib/tidak wajib.
- Preview ujian.
- Ambil soal dari Bank Soal.
- Pengaturan kelas, jadwal, PIN, acak soal, acak opsi, boleh kembali, tampilkan nilai.
- Publish membuat examPublic dengan examType=internal.
- Soal publik dipisah ke internalExamQuestions.
- KUNCI JAWABAN dipisah ke internalQuestionSecrets dan hanya admin yang boleh membaca.

PENTING:
V19.0 fokus pada builder + publikasi struktur ujian internal.
Mesin pengerjaan siswa dan koreksi otomatis belum diaktifkan dalam paket ini agar kunci jawaban
tidak pernah dikirim ke browser siswa sebelum arsitektur submission/scoring server-side tersedia.

WAJIB:
Publish firestore.rules V19.
```

### README-V20.txt

```text
PakKom Exambro V20.0 Professional Free
- Builder terpisah: builder.html
- UI workspace 4 tahap, mobile-first, autosave lokal
- Tidak menulis Firestore pada setiap ketikan
- Bank Soal admin-only
- Snapshot soal ketika publish
- Kunci jawaban internal admin-only
- Tidak memakai Firebase Storage
- Hosting tetap GitHub Pages; media dapat memakai Google Drive + Apps Script
WAJIB: publish firestore.rules V20.
```

### README.txt

```text
PAKKOM EXAMBRO V16.3 — CLASS SYNC FIX

PERBAIKAN:
- Kelola Kelas otomatis menyinkronkan kelas dari seluruh data siswa yang sudah tersimpan.
- Kelas dari import sebelum V16.2 otomatis dibuat ketika Kelola Kelas dibuka.
- Password awal kelas hasil sinkronisasi: 123456.
- Tombol Edit tersedia untuk mengganti nama/tampilan dan password kelas.
- Cache-busting index diperbarui ke v16.3.0 agar browser tidak memakai app.js/style.css lama.
- Judul halaman diperbarui ke V16.3.

FIRESTORE RULES:
- Tidak berubah dari V16.1.
```

## V20.2
Admin-only Rekap Tugas & Catatan; publish rules baru. Simpan manual, ekspor Excel.

## V21.0 Indigo Workspace
- Fixed Indigo theme; grouped admin navigation, dashboard shortcuts.
- Separate recap settings and assessment; direct L/S/K buttons, search, incomplete filter, sticky save.
- Restored missing internal question and secret rules. Existing data schema retained.
- Syntax checked; live Firebase/browser testing not performed.

## V21.0.1 Recap Save Fix
Store category values as a map of arrays; decode on edit. Firestore rules unchanged.

## V21.1
Multi-class recap: shared settings, class-specific records, legacy rows preserved, Excel per class and combined. Existing classes cannot be removed. Rules unchanged.

## V21.2 Smart Ledger
- Daftar, Fokus, Matriks; draft lokal; tampilan ringkas. Rules tetap.

## V28.8 kandidat integrasi

Dashboard kode bertahap, autentikasi portal terpisah, verifikasi waktu server pada kandidat Rules, preview sintetis dan perbaikan pemulihan autosave. Transport cadangan tetap nonaktif. Rincian ada di TEST_REPORT.md.

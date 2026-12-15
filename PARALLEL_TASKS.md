# Kepemilikan dan checkpoint

| Jalur | Worktree dan commit | Berkas dan verifikasi |
|---|---|---|
| A | qa/A 3b4c4a4 | Rules kandidat dan tes emulator, lihat SECURITY_A.md |
| B | qa/B 5824d62, 883592c | apk-entry, apk-access-code dan apkCodesAdmin dalam app.js, Chromium |
| C | qa/C de997bb, 0b176d0 | MainActivity, CodeDialog, ExamNavigation, SessionPin dan tes JVM |
| D | qa/D 8e8d088, qa/preview fffd8aa | Android XML dan apk-preview, Chromium |
| E | qa/E d1243e7, 0a48539 | runner internal app.js dan emergency-backup, lihat OFFLINE_E.md |
| F | qa/F bd26855, 9abe596 | tests/load-* dan PERFORMANCE_F.md |

Koordinator menggabungkan tiap worktree ke branch pengembangan asal, mengelola workflow, kontrak, integrasi emulator dan dokumentasi. Branch lokal qa/* tidak diperlukan untuk mengulang tes. Berkas produksi firestore.rules tetap utuh.

# APK integration release gate
## Kandidat V28.8 dan V5.5

Portal kini memakai akun password terverifikasi. Baca ../TEST_REPORT.md dan ../RELEASE_CHECKLIST.md untuk status terbaru. Login legacy, perlindungan data, backup darurat dan perangkat fisik masih menahan rilis.

## Riwayat sebelumnya

- Integration QA #13 and Security QA #6 passed at 928936e.
- Integrated rules candidate requires verified password student identity; current anonymous portal is incompatible. Do not deploy candidate or merge until resolved.
- Anonymous direct lookup does not provide enforceable rate limiting. Client cooldown alone is insufficient. Evaluate authenticated access or trusted rate-limited resolver before release.
- Server Firestore request.time is authoritative; device clock must not reject valid codes.
- Preview is synthetic and not a production integration test.
- Android build #15 passed; physical kiosk and failure recovery remain unverified.
- No production changes, no paid services.

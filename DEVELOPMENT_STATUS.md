# V28.5 Development checkpoint
Branch: v28.5-offline-protection
Implementation checkpoint: 33cf3616b3b10d389807a1730ce23a4d92753425
Verified prior QA: run 48727213974, commit 3698c658b1a9e1d2967275fbfb255c543e4dbf7f; syntax PASS, 3 IndexedDB tests PASS, logs inspected.
Changes: user-reported production rules baseline preserved under docs (contains unsafe legacy permissions; not a recommended deployment); candidate auto-lock requires original auth UID; emulator configuration demo-pakkom-v285 and 10 assertions added to CI.
New emulator QA: pending verification. Candidate rules are NOT production-ready.
Open critical/high: legacy login/password access, broad student/attempt/score/secret reads, anonymous ownership compatibility, server acknowledgement recovery, immutable submission metadata, offline boot and deadline review, Supabase authorization/reconciliation, browser integration and regression/load tests.
All release gates remain incomplete. Production unchanged. Do not publish candidate rules or deploy development app to production.
Next: inspect emulator job logs; fix failures; resolve legacy authentication and query dependencies before tightening remaining rules; test final submission recovery.

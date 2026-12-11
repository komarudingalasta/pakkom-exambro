# V28.5 Development checkpoint
Branch: v28.5-offline-protection
Implementation checkpoint: 33cf3616b3b10d389807a1730ce23a4d92753425
Verified prior QA: run 48727213974, commit 3698c658b1a9e1d2967275fbfb255c543e4dbf7f; syntax PASS, 3 IndexedDB tests PASS, logs inspected.
Changes: user-reported production rules baseline preserved under docs (contains unsafe legacy permissions; not a recommended deployment); candidate auto-lock requires original auth UID; emulator configuration demo-pakkom-v285 and 10 assertions added to CI.
New emulator QA: pending verification. Candidate rules are NOT production-ready.
Open critical/high: legacy login/password access, broad student/attempt/score/secret reads, anonymous ownership compatibility, server acknowledgement recovery, immutable submission metadata, offline boot and deadline review, Supabase authorization/reconciliation, browser integration and regression/load tests.
All release gates remain incomplete. Production unchanged. Do not publish candidate rules or deploy development app to production.
Next: inspect emulator job logs; fix failures; resolve legacy authentication and query dependencies before tightening remaining rules; test final submission recovery.

## Subsequent checkpoint
Implementation: de1dae87a852a7c5e5643dea0f754a1f77686bc2.
Emulator run 48727986455: both jobs PASS; logs inspected, ten assertions passed. Run 48728964397: workflow success, individual logs not inspected in this session. Local locked submission ID immutable (d1b82ff, 8e741d2). Completed session status checked before question fetch; transaction returns acknowledged revision rather than incrementing blindly. Latest code not yet runtime verified. Completed server status is not proof that every local answer was accepted; draft retained for review. Remaining blockers above still apply. No production release.

## Authentication and backup checkpoint
Commit 677debf: CI run 48732048826 success (workflow level; no browser auth test). Commit 02719631d3aece9e72aaf163a4c985a32db07f66 blocks misleading legacy reset for mapped Firebase users; not yet tested. Verified reset requires trusted administrative backend, not client credentials. Supabase pakkom-exambro-dev rfqnbeavnxfmmwuclcqn ACTIVE_HEALTHY; public tables and Edge Functions empty as observed via connector. No schema changes or deployment. Legacy login and credential exposure remain release blockers. Production unchanged.

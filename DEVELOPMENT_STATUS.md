# V28.5 Development checkpoint
Branch: v28.5-offline-protection
Code checkpoint: 2a75b552c4fe931ec52283f81b3a2b906e65c686
QA workflow checkpoint: 26aa7a0d93469c2e4b15a926ddea1f1df0f6cc51

Implemented: IndexedDB integration in verified exam flow; queued writes; local revision checks; locked snapshot protection; final snapshot comparison; session identity check; permanent retry stop; reconnect listener cleanup.
Tests added: isolated IndexedDB identity, revision, locked snapshot, concurrent writes; CI syntax checks.
QA status: NOT TESTED — workflow query returned no runs at checkpoint. No browser, Firebase or Supabase integration tests executed.
Release blockers: server revision enforcement, safe legacy migration, offline boot/recovery, final submission persistence and reconciliation, secure Supabase backup, retention, admin monitoring, security rules and regression testing.
Next: inspect CI runs and fix failures; audit Firestore rules and session migration; complete server revision protocol before enabling recovery or emergency backup.
Production unchanged. No stable release or deployment authorized by this checkpoint.

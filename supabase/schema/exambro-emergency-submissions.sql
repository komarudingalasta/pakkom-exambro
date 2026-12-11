create table public.exambro_emergency_submissions (
 submission_id uuid primary key,
 firebase_uid text not null check (length(firebase_uid) between 1 and 128),
 student_id text not null check (length(student_id) between 1 and 256),
 exam_id text not null check (length(exam_id) between 1 and 256),
 session_id text not null check (length(session_id) between 1 and 256),
 server_revision bigint not null check (server_revision >= 0),
 answers jsonb not null check (jsonb_typeof(answers)='object' and octet_length(answers::text)<=262144),
 received_at timestamptz not null default now(),
 reconciliation_status text not null default 'pending' check (reconciliation_status in ('pending','needs_review','reconciled')),
 reconciled_at timestamptz,
 unique(firebase_uid,exam_id,session_id),
 check ((reconciliation_status='reconciled')=(reconciled_at is not null))
);
alter table public.exambro_emergency_submissions enable row level security;
revoke all on public.exambro_emergency_submissions from public, anon, authenticated, service_role;
grant select on public.exambro_emergency_submissions to service_role;
grant insert (submission_id,firebase_uid,student_id,exam_id,session_id,server_revision,answers) on public.exambro_emergency_submissions to service_role;
grant update (reconciliation_status,reconciled_at) on public.exambro_emergency_submissions to service_role;
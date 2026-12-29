-- Lets the owner's own AI app (Claude, ChatGPT or Google Antigravity) do the agents' work, so no AI key is needed.
-- Run once, after 0007. It does not depend on 0005.

-- One row for each app the owner allowed. Only fingerprints of its keys are kept.
-- Deleting the row ends its access at once.
create table public.app_links (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) between 1 and 60),
  app_hash text not null,
  redirect_uri text not null,
  challenge text not null,
  code_hash text unique,
  code_until timestamptz,
  access_hash text unique,
  access_until timestamptz,
  refresh_hash text unique,
  refresh_until timestamptz,
  created_at timestamptz not null default now(),
  last_used_at timestamptz
);
-- Keys are renewed every hour, so only allowing and disconnecting an app is logged.
create trigger audit after insert or delete on public.app_links
  for each row execute function public.write_audit();

-- One piece of work that an app is doing as one of the agents.
create table public.app_runs (
  id uuid primary key default gen_random_uuid(),
  agent_id text not null references public.agent_settings (agent_id),
  client_id uuid references public.clients (id) on delete cascade,
  task_id uuid references public.tasks (id) on delete set null,
  instruction text not null default '',
  created_at timestamptz not null default now(),
  finished_at timestamptz
);
-- The map searches and new leads of one piece of work, to keep both within fair limits.
create table public.app_run_steps (
  id bigint generated always as identity primary key,
  run_id uuid not null references public.app_runs (id) on delete cascade,
  kind text not null check (kind in ('search', 'found', 'lead')),
  found jsonb not null default '[]'
);
create index on public.app_run_steps (run_id, kind);

-- Permissions: the server only.
alter table public.app_links enable row level security;
alter table public.app_runs enable row level security;
alter table public.app_run_steps enable row level security;
revoke all on public.app_links, public.app_runs, public.app_run_steps from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
grant all on public.app_links, public.app_runs, public.app_run_steps to service_role;

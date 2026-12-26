-- Vraj Digital Marketing Ai Agency: database schema and security rules.
-- Run this once in the Supabase SQL editor on a new project.
--
-- Security model
--   * Every table has row level security on. With no matching policy, access is denied.
--   * Only a signed-in user listed in public.members as 'owner' can read or change data.
--   * If the owner has two-factor sign-in turned on, a password alone is not enough.
--   * Google and Clarity credentials live in connection_secrets, which no browser can read.
--   * The AI worker writes through the server only.

create extension if not exists pgcrypto;

-- Who may use the app ------------------------------------------------------
create table public.members (
  user_id uuid primary key references auth.users (id) on delete cascade,
  role text not null check (role in ('owner')),
  created_at timestamptz not null default now()
);

create function public.is_owner() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
      select 1 from public.members m
      where m.user_id = (select auth.uid()) and m.role = 'owner'
    )
    and (
      coalesce((select auth.jwt()) ->> 'aal', 'aal1') = 'aal2'
      or not exists (
        select 1 from auth.mfa_factors f
        where f.user_id = (select auth.uid()) and f.status::text = 'verified'
      )
    );
$$;

-- Agency settings: exactly one row -----------------------------------------
create table public.settings (
  id boolean primary key default true check (id),
  currency text not null default 'INR' check (currency ~ '^[A-Z]{3}$'),
  timezone text not null default 'Asia/Kolkata',
  monthly_ai_budget_usd numeric(10,2) not null default 50 check (monthly_ai_budget_usd >= 0),
  schedules_enabled boolean not null default true,
  house_rules text not null default '',
  updated_at timestamptz not null default now()
);
insert into public.settings default values;

-- Clients ------------------------------------------------------------------
create table public.clients (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 200),
  industry text not null default '',
  website text not null default '' check (website = '' or website ~* '^https?://'),
  status text not null default 'onboarding' check (status in ('onboarding','active','paused','ended')),
  contract text not null default 'Retainer',
  monthly_value numeric(12,2) not null default 0 check (monthly_value >= 0),
  services text[] not null default '{}',
  brief text not null default '',
  notes text not null default '',
  created_at timestamptz not null default now()
);

create table public.goals (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients (id) on delete cascade,
  source text not null,
  metric text not null,
  target numeric not null check (target > 0),
  created_at timestamptz not null default now(),
  unique (client_id, source, metric)
);

-- Sales pipeline -----------------------------------------------------------
create table public.leads (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 200),
  company text not null default '',
  email text not null default '',
  phone text not null default '',
  website text not null default '',
  interest text not null default '',
  stage text not null default 'new' check (stage in ('new','contacted','proposal','won','lost')),
  value numeric(12,2) not null default 0,
  score int check (score between 0 and 100),
  score_reason text not null default '',
  notes text not null default '',
  created_at timestamptz not null default now()
);

-- Tasks --------------------------------------------------------------------
create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  client_id uuid references public.clients (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 300),
  details text not null default '',
  agent_id text,
  status text not null default 'open' check (status in ('open','in_progress','done')),
  priority text not null default 'medium' check (priority in ('low','medium','high')),
  due_date date,
  created_by text not null default 'owner',
  created_at timestamptz not null default now()
);

-- AI team ------------------------------------------------------------------
create table public.agent_settings (
  agent_id text primary key,
  enabled boolean not null default true,
  schedule text not null default 'weekly' check (schedule in ('off','daily','weekly')),
  instructions text not null default ''
);
insert into public.agent_settings (agent_id, schedule) values
  ('jarvis','daily'), ('google_ads','weekly'), ('seo','weekly'), ('meta_ads','off'),
  ('content','weekly'), ('web','off'), ('analytics','weekly'), ('sales','daily');

create table public.agent_jobs (
  id uuid primary key default gen_random_uuid(),
  agent_id text not null,
  client_id uuid references public.clients (id) on delete cascade,
  instruction text not null default '',
  trigger text not null default 'owner' check (trigger in ('owner','jarvis','schedule','revision')),
  status text not null default 'queued' check (status in ('queued','running','done','failed')),
  attempts int not null default 0,
  result text not null default '',
  error text not null default '',
  created_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz
);
create index on public.agent_jobs (status, created_at);
-- The daily schedule can never queue the same agent twice for one client.
create unique index agent_jobs_one_scheduled on public.agent_jobs
  (agent_id, coalesce(client_id, '00000000-0000-0000-0000-000000000000'::uuid))
  where status in ('queued','running') and trigger = 'schedule';

-- Everything an agent produces waits here for the owner's decision.
create table public.work_items (
  id uuid primary key default gen_random_uuid(),
  agent_id text not null,
  client_id uuid references public.clients (id) on delete cascade,
  lead_id uuid references public.leads (id) on delete cascade,
  job_id uuid references public.agent_jobs (id) on delete set null,
  category text not null default 'recommendation',
  title text not null,
  summary text not null default '',
  content text not null default '',
  impact int not null default 3 check (impact between 1 and 5),
  effort int not null default 3 check (effort between 1 and 5),
  status text not null default 'pending' check (status in ('pending','approved','applied','rejected')),
  feedback text not null default '',
  decided_at timestamptz,
  created_at timestamptz not null default now()
);
create index on public.work_items (status, created_at desc);

create table public.ai_usage (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  agent_id text not null,
  client_id uuid references public.clients (id) on delete set null,
  model text not null,
  input_tokens bigint not null default 0,
  output_tokens bigint not null default 0,
  cost_usd numeric(12,6) not null default 0
);
create index on public.ai_usage (created_at);

-- Jarvis conversations -----------------------------------------------------
create table public.conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  title text not null default 'New chat',
  created_at timestamptz not null default now()
);
create table public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  role text not null check (role in ('user','assistant')),
  content text not null,
  created_at timestamptz not null default clock_timestamp()
);
create index on public.messages (conversation_id, created_at);

-- Integrations -------------------------------------------------------------
create table public.connections (
  id uuid primary key default gen_random_uuid(),
  provider text not null check (provider in ('google','clarity')),
  label text not null default '',
  status text not null default 'connected' check (status in ('connected','needs_reconnect')),
  scopes text not null default '',
  created_at timestamptz not null default now()
);
create table public.connection_secrets (
  connection_id uuid primary key references public.connections (id) on delete cascade,
  ciphertext text not null
);
create table public.oauth_states (
  state_hash text primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  expires_at timestamptz not null
);
create table public.client_sources (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients (id) on delete cascade,
  connection_id uuid not null references public.connections (id) on delete cascade,
  source text not null check (source in ('google_ads','gsc','ga4','clarity')),
  external_id text not null default '',
  external_name text not null default '',
  login_customer_id text not null default '',
  last_synced_at timestamptz,
  last_error text not null default '',
  unique (client_id, source)
);
create table public.metric_daily (
  client_id uuid not null references public.clients (id) on delete cascade,
  source text not null,
  date date not null,
  metric text not null,
  value numeric not null,
  primary key (client_id, source, date, metric)
);
create table public.source_snapshots (
  client_id uuid not null references public.clients (id) on delete cascade,
  source text not null,
  captured_at timestamptz not null default now(),
  payload jsonb not null,
  primary key (client_id, source)
);

-- Audit log: written by triggers, cannot be edited ---------------------------
create table public.audit_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor uuid,
  action text not null,
  entity text not null,
  entity_id text,
  detail text not null default ''
);

create function public.write_audit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  r jsonb := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
begin
  insert into public.audit_log (actor, action, entity, entity_id, detail)
  values (
    (select auth.uid()), lower(tg_op), tg_table_name,
    coalesce(r ->> 'id', r ->> 'agent_id', r ->> 'user_id'),
    coalesce(r ->> 'title', r ->> 'name', r ->> 'label', r ->> 'source', '')
      || case when r ? 'status' then ' [' || (r ->> 'status') || ']' else '' end
  );
  return null;
end $$;

do $$
declare t text;
begin
  foreach t in array array['clients','leads','work_items','agent_settings','settings','members','connections'] loop
    execute format('create trigger audit after insert or update or delete on public.%I
      for each row execute function public.write_audit()', t);
  end loop;
end $$;
-- Syncing touches client_sources often, so only linking and unlinking is logged.
create trigger audit after insert or delete on public.client_sources
  for each row execute function public.write_audit();

-- Server-only helpers --------------------------------------------------------
create function public.claim_job() returns setof public.agent_jobs
language plpgsql security definer set search_path = '' as $$
begin
  -- A run that never reported back is retried once, then marked as failed.
  update public.agent_jobs set
    status = case when attempts >= 2 then 'failed' else 'queued' end,
    error = case when attempts >= 2 then 'The run stopped before finishing.' else error end,
    finished_at = case when attempts >= 2 then now() end
  where status = 'running' and started_at < now() - interval '10 minutes';

  return query
    update public.agent_jobs j
    set status = 'running', started_at = now(), attempts = j.attempts + 1
    where j.id = (
      select q.id from public.agent_jobs q
      where q.status = 'queued' order by q.created_at limit 1
      for update skip locked
    )
    returning j.*;
end $$;

create function public.ai_spend_this_month() returns numeric
language sql stable security invoker set search_path = '' as $$
  select coalesce(sum(cost_usd), 0) from public.ai_usage
  where created_at >= date_trunc('month', now());
$$;

-- Each goal with the actual total for the latest 30 days of data.
create function public.goal_progress()
returns table (client_id uuid, source text, metric text, target numeric, current numeric)
language sql stable security invoker set search_path = '' as $$
  select g.client_id, g.source, g.metric, g.target,
    (select case when g.metric in ('position','engagement_rate') then avg(d.value) else sum(d.value) end
     from public.metric_daily d
     where d.client_id = g.client_id and d.source = g.source and d.metric = g.metric
       and d.date > (select max(x.date) from public.metric_daily x where x.client_id = g.client_id and x.source = g.source) - 30)
  from public.goals g;
$$;

-- Permissions ----------------------------------------------------------------
revoke all on all tables in schema public from anon, authenticated;
revoke execute on all functions in schema public from public, anon, authenticated;
grant usage on schema public to authenticated, service_role;
grant all on all tables in schema public to service_role;
revoke update, delete, truncate on public.audit_log from service_role;
grant execute on all functions in schema public to service_role;
grant execute on function public.is_owner(), public.ai_spend_this_month(), public.goal_progress() to authenticated;

do $$
declare t text;
begin
  foreach t in array array['members','settings','clients','goals','leads','tasks','agent_settings',
    'agent_jobs','work_items','ai_usage','conversations','messages','connections','connection_secrets',
    'oauth_states','client_sources','metric_daily','source_snapshots','audit_log'] loop
    execute format('alter table public.%I enable row level security', t);
  end loop;

  -- The owner can view and change these from the app.
  foreach t in array array['clients','goals','leads','tasks'] loop
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('create policy owner_all on public.%I for all to authenticated
      using ((select public.is_owner())) with check ((select public.is_owner()))', t);
  end loop;

  -- The owner can view and update these, but not add or remove rows.
  foreach t in array array['settings','agent_settings','work_items'] loop
    execute format('grant select, update on public.%I to authenticated', t);
    execute format('create policy owner_read on public.%I for select to authenticated using ((select public.is_owner()))', t);
    execute format('create policy owner_update on public.%I for update to authenticated
      using ((select public.is_owner())) with check ((select public.is_owner()))', t);
  end loop;

  -- View only: these are written by the server.
  foreach t in array array['members','agent_jobs','ai_usage','messages','connections','client_sources',
    'metric_daily','source_snapshots','audit_log'] loop
    execute format('grant select on public.%I to authenticated', t);
    execute format('create policy owner_read on public.%I for select to authenticated using ((select public.is_owner()))', t);
  end loop;
end $$;

grant select, delete on public.conversations to authenticated;
create policy own_read on public.conversations for select to authenticated
  using ((select public.is_owner()) and user_id = (select auth.uid()));
create policy own_delete on public.conversations for delete to authenticated
  using ((select public.is_owner()) and user_id = (select auth.uid()));

-- connection_secrets and oauth_states have no grant and no policy on purpose:
-- only the server can reach them.

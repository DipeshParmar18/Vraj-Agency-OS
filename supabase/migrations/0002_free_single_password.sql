-- One access password instead of Supabase users, free AI instead of a paid budget,
-- and a name, a picture and skills for each agent.
-- Run once, after 0001_init.sql.
--
-- Security model after this file
--   * Browsers never talk to the database. Every request goes through the app's server.
--   * The server checks the access password, then uses the secret key.
--   * The public (anon) and signed-in (authenticated) roles can reach nothing at all.

-- Remove everything that was tied to a Supabase user ---------------------------
do $$
declare p record;
begin
  for p in select policyname, tablename from pg_policies where schemaname = 'public' loop
    execute format('drop policy %I on public.%I', p.policyname, p.tablename);
  end loop;
end $$;
drop function public.is_owner();
drop table public.members;
alter table public.conversations drop column user_id;
alter table public.oauth_states drop column user_id;

-- Free AI has a daily number of requests, not a price --------------------------
drop function public.ai_spend_this_month();
alter table public.ai_usage drop column cost_usd;
alter table public.settings drop column monthly_ai_budget_usd;
alter table public.settings add column daily_ai_requests int not null default 450 check (daily_ai_requests between 0 and 100000);

-- Claude is billed by use, so it is off (0 requests a day) until the owner turns it on for Jarvis.
alter table public.settings add column jarvis_claude_requests int not null default 0 check (jarvis_claude_requests between 0 and 1000);

-- Google starts a new day at midnight Pacific time. Claude is counted on its own.
create function public.ai_requests_today(claude boolean default false) returns bigint
language sql stable security invoker set search_path = '' as $$
  select count(*) from public.ai_usage
  where created_at >= date_trunc('day', now() at time zone 'America/Los_Angeles') at time zone 'America/Los_Angeles'
    and (model like 'claude%') = claude;
$$;

-- Agents: the owner's own name and picture. Empty means the built-in one --------
alter table public.agent_settings
  add column name text not null default '' check (length(name) <= 40),
  add column avatar text not null default ''
    check (avatar = '' or (length(avatar) <= 150000 and avatar ~ '^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$'));

-- Skills: instructions the owner uploads for one agent ---------------------------
create table public.agent_skills (
  id uuid primary key default gen_random_uuid(),
  agent_id text not null references public.agent_settings(agent_id),
  title text not null check (length(title) between 1 and 120),
  content text not null check (length(content) between 1 and 60000),
  enabled boolean not null default true,
  created_at timestamptz not null default now()
);
create index on public.agent_skills (agent_id);

-- An agent reads its skills before every step, so long ones would use up the free allowance.
create function public.check_skill_size() returns trigger
language plpgsql set search_path = '' as $$
begin
  perform 1 from public.agent_settings where agent_id = new.agent_id for update; -- one upload at a time
  if new.enabled and length(new.content) + coalesce((
    select sum(length(content)) from public.agent_skills where agent_id = new.agent_id and enabled and id <> new.id
  ), 0) > 60000 then
    raise exception 'An agent can use up to 60,000 characters of skills at once. Turn one off or remove one first.';
  end if;
  return new;
end $$;
create trigger size before insert or update on public.agent_skills
  for each row execute function public.check_skill_size();
create trigger audit after insert or update or delete on public.agent_skills
  for each row execute function public.write_audit();

-- Slows down anyone guessing the password --------------------------------------
create table public.login_attempts (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  source text not null
);
create index on public.login_attempts (at);

-- Permissions: the server only -------------------------------------------------
alter table public.login_attempts enable row level security;
alter table public.agent_skills enable row level security;
revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
revoke execute on all functions in schema public from public, anon, authenticated;
grant all on public.login_attempts, public.agent_skills to service_role;
grant execute on all functions in schema public to service_role;

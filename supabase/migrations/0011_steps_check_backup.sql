-- Live steps, a check by a senior agent, and Groq as a free backup. Run once, after 0010_gemini_key.sql. No data is deleted.

-- What the agent did, in order, and how the senior agent scored it. No score means that nobody checked it.
alter table public.agent_jobs
  add column steps jsonb not null default '[]' check (jsonb_typeof(steps) = 'array'),
  add column review_score int check (review_score between 1 and 10),
  add column review_note text not null default '';

-- A second free key, used while Gemini is at its limit.
alter table public.ai_keys drop constraint ai_keys_id_check;
alter table public.ai_keys add constraint ai_keys_id_check check (id in ('gemini', 'groq'));

-- Groq has its own allowance, so its requests do not count towards Gemini's daily number.
create or replace function public.ai_requests_today(claude boolean default false) returns bigint
language sql stable security invoker set search_path = '' as $$
  select count(*) from public.ai_usage
  where created_at >= date_trunc('day', now() at time zone 'America/Los_Angeles') at time zone 'America/Los_Angeles'
    and (model like 'claude%') = claude and model not like 'groq/%';
$$;

-- Every agent can use Gemini (free) or Claude (paid). Run once, after 0002_free_single_password.sql.
-- Claude stays off for the whole team while its daily number of requests is 0.
alter table public.agent_settings add column ai text not null default 'gemini' check (ai in ('gemini', 'claude'));
alter table public.settings rename column jarvis_claude_requests to daily_claude_requests;

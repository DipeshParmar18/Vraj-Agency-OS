-- Gemini inside the app, on the owner's own free key. Run once, after 0009_working_app.sql. No data is deleted.

-- Until now, the choice "gemini" meant Google Antigravity. The two are separate choices from here on.
alter table public.settings drop constraint settings_working_app_check;
update public.settings set working_app = 'antigravity' where working_app = 'gemini';
alter table public.settings add constraint settings_working_app_check check (working_app in ('claude', 'chatgpt', 'gemini', 'antigravity'));

-- The owner's Gemini key, encrypted. It never goes back to a browser.
create table public.ai_keys (
  id text primary key check (id = 'gemini'),
  ciphertext text not null,
  created_at timestamptz not null default now()
);
create trigger audit after insert or delete on public.ai_keys
  for each row execute function public.write_audit();
alter table public.ai_keys enable row level security;
revoke all on public.ai_keys from anon, authenticated;
grant all on public.ai_keys to service_role;

-- A run can belong to a task. The task then follows the run, also when a run is given up.
alter table public.agent_jobs add column task_id uuid references public.tasks (id) on delete set null;
-- One run at a time for each task, however often Run is pressed.
create unique index agent_jobs_one_per_task on public.agent_jobs (task_id) where status in ('queued', 'running');
create function public.move_task() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- The owner may have moved the task in the meantime. That choice stays.
  update public.tasks set status = case new.status when 'done' then 'review' else 'open' end
  where id = new.task_id and status = 'in_progress';
  return null;
end $$;
revoke all on function public.move_task() from public, anon, authenticated;
create trigger move_task after update of status on public.agent_jobs
  for each row when (new.task_id is not null and new.status in ('done', 'failed') and old.status is distinct from new.status)
  execute function public.move_task();

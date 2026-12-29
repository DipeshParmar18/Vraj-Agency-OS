-- Claude starts by itself when a task is given to an agent. Run once, after 0012_social_agent.sql. No data is changed or deleted.

-- The address and key of the owner's scheduled task in Claude, saved encrypted like the other keys.
alter table public.ai_keys drop constraint ai_keys_id_check;
alter table public.ai_keys add constraint ai_keys_id_check check (id in ('gemini', 'groq', 'claude'));

-- When the app asked Claude to do the task, whether a run has taken it, and where to watch that run.
alter table public.tasks
  add column claude_asked_at timestamptz,
  add column claude_taken boolean not null default false,
  add column claude_url text not null default '';

-- A task that leaves In progress is no longer Claude's.
create function public.release_task() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.claude_asked_at := null;
  new.claude_taken := false;
  return new;
end $$;
revoke all on function public.release_task() from public, anon, authenticated;
create trigger release_task before update of status on public.tasks
  for each row when (old.status = 'in_progress' and new.status <> 'in_progress') execute function public.release_task();

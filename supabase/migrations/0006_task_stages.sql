-- Task stages: To do, In progress, Review, Approved, Done. Existing tasks keep their stage.
-- Run once, after 0004. It does not depend on 0005.

alter table public.tasks drop constraint tasks_status_check;
alter table public.tasks add constraint tasks_status_check
  check (status in ('open','in_progress','review','approved','done'));

-- When a task was finished, so the app can tell whether it was on time.
alter table public.tasks add column done_at timestamptz;

create function public.set_done_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.status <> 'done' then new.done_at := null;
  elsif tg_op = 'INSERT' or old.status <> 'done' then new.done_at := now();
  end if;
  return new;
end $$;
revoke execute on function public.set_done_at() from public, anon, authenticated;
create trigger done_at before insert or update of status on public.tasks
  for each row execute function public.set_done_at();

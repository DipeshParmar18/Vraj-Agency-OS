-- Shows the leads of a task in the app, and where each one was found. Run once, after 0013_claude_starts.sql. No data is changed or deleted.
alter table public.leads
  add column task_id uuid references public.tasks (id) on delete set null,
  add column city text not null default '',
  add column source_url text not null default '';
create index on public.leads (task_id);

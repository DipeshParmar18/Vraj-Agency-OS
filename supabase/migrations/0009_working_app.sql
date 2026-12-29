-- The AI app that does the agents' work. Empty means the app that was connected last. Run once, after 0008_claude_app.sql.
alter table public.settings add column working_app text check (working_app in ('claude', 'chatgpt', 'gemini'));

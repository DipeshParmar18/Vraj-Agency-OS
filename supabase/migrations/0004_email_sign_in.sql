-- Sign-in with an email and a password (Supabase Auth) instead of one access password.
-- Run once, after 0003_choose_ai.sql.
--
-- Supabase Auth only checks the email and the password. The app's server then decides who may
-- come in, and keeps its own list of signed-in browsers here, so that signing out or changing
-- the password ends access at once. Browsers still have no access to the database.
create table public.sign_ins (
  token_hash text primary key,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
alter table public.sign_ins enable row level security;
revoke all on public.sign_ins from anon, authenticated;
grant all on public.sign_ins to service_role;

-- The one person who may come in: whoever first confirms an email and chooses a password.
-- To hand the app to another email, delete the row here and create the account again.
create table public.owner (
  only_one boolean primary key default true check (only_one),
  email text not null check (email = lower(email)),
  created_at timestamptz not null default now()
);
alter table public.owner enable row level security;
revoke all on public.owner from anon, authenticated;
grant all on public.owner to service_role;

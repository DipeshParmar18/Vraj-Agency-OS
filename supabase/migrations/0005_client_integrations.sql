-- Every client has its own Google and Clarity connections. Nothing is shared between clients.
-- Run once, after 0004_email_sign_in.sql. It stops, and changes nothing, if connections were already saved:
-- they belong to no client, so disconnect them in the app first.
alter table public.connections
  add column client_id uuid not null references public.clients (id) on delete cascade,
  add constraint one_login_per_client unique (client_id, provider, label),
  add constraint connection_of_client unique (id, client_id);

-- A client's data can only come through that client's own connection.
alter table public.client_sources
  drop constraint client_sources_connection_id_fkey,
  add constraint own_connection foreign key (connection_id, client_id)
    references public.connections (id, client_id) on delete cascade;

-- Remembers which client a Google sign-in was started for.
delete from public.oauth_states;
alter table public.oauth_states
  add column client_id uuid not null references public.clients (id) on delete cascade;

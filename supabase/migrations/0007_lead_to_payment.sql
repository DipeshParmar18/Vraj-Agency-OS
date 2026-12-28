-- Everything between a qualified lead and the final payment: meetings, proposals, agreements,
-- checklists, monthly reports, invoices and payments.
-- Run once. It only adds tables and columns, so nothing that is already saved changes.

-- Contact and billing details of a client, and the lead it came from ---------------
alter table public.clients
  add column lead_id uuid unique references public.leads (id) on delete set null,
  add column contact_name text not null default '',
  add column email text not null default '',
  add column phone text not null default '',
  add column address text not null default '',
  add column state text not null default '',
  add column gstin text not null default '';

-- The agency's own details, printed on proposals, agreements and invoices ----------
alter table public.settings
  add column business_name text not null default 'Vraj Digital Marketing Ai Agency',
  add column business_address text not null default '',
  add column business_state text not null default '',
  add column business_email text not null default '',
  add column business_phone text not null default '',
  add column business_gstin text not null default '',
  add column sac_code text not null default '',
  add column tax_percent numeric(5,2) not null default 0 check (tax_percent between 0 and 100),
  add column upi_id text not null default '' check (upi_id = '' or upi_id ~ '^[A-Za-z0-9._-]+@[A-Za-z0-9.-]+$'),
  add column bank_details text not null default '',
  add column invoice_prefix text not null default 'VDM' check (invoice_prefix ~ '^[A-Z0-9]{1,5}$'),
  add column payment_days int not null default 7 check (payment_days between 0 and 120);

create table public.meetings (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid references public.leads (id) on delete cascade,
  client_id uuid references public.clients (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 200),
  starts_at timestamptz not null,
  place text not null default '',
  notes text not null default '',
  next_step text not null default '',
  status text not null default 'planned' check (status in ('planned','done','cancelled')),
  created_at timestamptz not null default now()
);

create table public.proposals (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid references public.leads (id) on delete set null,
  client_id uuid references public.clients (id) on delete set null,
  to_name text not null check (char_length(to_name) between 1 and 200),
  title text not null check (char_length(title) between 1 and 200),
  goal text not null default '',
  scope text not null default '',
  timeline text not null default '',
  terms text not null default '',
  items jsonb not null default '[]' check (jsonb_typeof(items) = 'array'),
  valid_until date,
  status text not null default 'draft' check (status in ('draft','sent','accepted','declined')),
  sent_on date,
  created_at timestamptz not null default now()
);

create table public.agreements (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients (id) on delete cascade,
  proposal_id uuid unique references public.proposals (id) on delete set null,
  title text not null check (char_length(title) between 1 and 200),
  body text not null default '',
  start_date date not null,
  end_date date check (end_date >= start_date),
  status text not null default 'draft' check (status in ('draft','sent','signed','ended')),
  signed_by text not null default '',
  signed_on date,
  created_at timestamptz not null default now(),
  check (status <> 'signed' or (signed_by <> '' and signed_on is not null))
);

-- What to collect when a client starts, and what to hand over when a client leaves.
create table public.checklist_items (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients (id) on delete cascade,
  phase text not null check (phase in ('onboarding','closing')),
  position int not null default 0,
  title text not null check (char_length(title) between 1 and 200),
  help text not null default '',
  done_on date,
  created_at timestamptz not null default now(),
  unique (client_id, phase, title)
);

create table public.reports (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients (id) on delete cascade,
  month date not null check (extract(day from month) = 1),
  summary text not null default '',
  work_done text not null default '',
  next_steps text not null default '',
  figures jsonb not null default '[]' check (jsonb_typeof(figures) = 'array'),
  status text not null default 'draft' check (status in ('draft','sent')),
  created_at timestamptz not null default now(),
  unique (client_id, month)
);

-- Money records stay when a client is deleted, so the link to the client is only cleared.
create table public.invoices (
  id uuid primary key default gen_random_uuid(),
  client_id uuid references public.clients (id) on delete set null,
  proposal_id uuid references public.proposals (id) on delete set null,
  number text not null default '',
  issue_date date not null,
  due_date date not null check (due_date >= issue_date),
  -- The month a retainer invoice is for, so that no month is billed twice.
  for_month date check (extract(day from for_month) = 1),
  items jsonb not null default '[]' check (jsonb_typeof(items) = 'array'),
  tax_percent numeric(5,2) not null default 0 check (tax_percent between 0 and 100),
  notes text not null default '',
  status text not null default 'draft' check (status in ('draft','issued','cancelled')),
  -- Copies of both sides' details, taken when the invoice is issued.
  bill_from jsonb not null default '{}',
  bill_to jsonb not null default '{}',
  last_reminded_on date,
  created_at timestamptz not null default now()
);
create unique index invoice_number on public.invoices (number) where number <> '';
create unique index invoice_one_per_month on public.invoices (client_id, for_month) where status <> 'cancelled';

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references public.invoices (id) on delete restrict,
  amount numeric(12,2) not null check (amount > 0),
  paid_on date not null,
  -- 'tds' is tax the client held back and paid to the government in the agency's name.
  method text not null default 'upi' check (method in ('upi','bank','cash','card','cheque','other','tds')),
  reference text not null default '',
  created_at timestamptz not null default now()
);
create index on public.payments (invoice_id);

-- An issued invoice gets the next number and is then locked ------------------------
create function public.guard_invoice() returns trigger
language plpgsql set search_path = '' as $$
declare
  s public.settings;
  c public.clients;
  series text;
  first_year int;
begin
  if tg_op = 'INSERT' then
    if new.status <> 'draft' or new.number <> '' then raise exception 'A new invoice starts as a draft.'; end if;
    return new;
  end if;
  if tg_op = 'DELETE' then
    if old.status <> 'draft' then raise exception 'An issued invoice cannot be deleted. Cancel it instead.'; end if;
    return old;
  end if;

  if old.status = 'draft' then
    if new.number <> '' then raise exception 'The app gives the number when the invoice is issued.'; end if;
    if new.status = 'draft' then return new; end if;
    if new.status = 'cancelled' then raise exception 'Delete a draft instead of cancelling it.'; end if;

    if jsonb_array_length(new.items) = 0 then raise exception 'Add at least one line before you issue the invoice.'; end if;
    -- Locking the one settings row means two invoices can never take the same number.
    select * into s from public.settings for update;
    if new.tax_percent > 0 and s.business_gstin = '' then raise exception 'Add your GSTIN in your business details before you charge GST.'; end if;
    select * into c from public.clients where id = new.client_id;
    if c.id is null then raise exception 'Choose a client first.'; end if;
    new.bill_from := jsonb_build_object('name', s.business_name, 'address', s.business_address, 'state', s.business_state, 'email', s.business_email,
      'phone', s.business_phone, 'gstin', s.business_gstin, 'sac', s.sac_code, 'upi', s.upi_id, 'bank', s.bank_details, 'currency', s.currency);
    new.bill_to := jsonb_build_object('name', c.name, 'contact', c.contact_name, 'address', c.address, 'state', c.state, 'email', c.email, 'phone', c.phone, 'gstin', c.gstin);
    -- India's financial year starts on 1 April, and numbering starts again with it.
    first_year := extract(year from new.issue_date - interval '3 months');
    series := s.invoice_prefix || '/' || to_char(first_year % 100, 'FM00') || to_char((first_year + 1) % 100, 'FM00') || '/';
    select series || to_char(coalesce(max(right(i.number, 4)::int), 0) + 1, 'FM0000') into new.number
      from public.invoices i where left(i.number, length(series)) = series;
    return new;
  end if;

  if old.status = 'cancelled' and new.status <> 'cancelled' or new.status = 'draft' then raise exception 'This invoice is closed.'; end if;
  if new.status = 'cancelled' and old.status = 'issued' and exists (select 1 from public.payments where invoice_id = old.id) then
    raise exception 'This invoice has a payment. Remove the payment first.';
  end if;
  if (to_jsonb(new) - array['status','client_id','proposal_id','last_reminded_on']) is distinct from (to_jsonb(old) - array['status','client_id','proposal_id','last_reminded_on']) then
    raise exception 'An issued invoice cannot be changed. Cancel it and make a new one.';
  end if;
  return new;
end $$;
create trigger guard before insert or update or delete on public.invoices
  for each row execute function public.guard_invoice();

create function public.guard_payment() returns trigger
language plpgsql set search_path = '' as $$
begin
  perform 1 from public.invoices where id = new.invoice_id and status = 'issued' for update;
  if not found then raise exception 'Issue the invoice before you add a payment.'; end if;
  return new;
end $$;
create trigger guard before insert or update on public.payments
  for each row execute function public.guard_payment();

-- Activity log: also names invoices by their number and payments by their amount -----
create or replace function public.write_audit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  r jsonb := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
begin
  insert into public.audit_log (actor, action, entity, entity_id, detail)
  values (
    (select auth.uid()), lower(tg_op), tg_table_name,
    coalesce(r ->> 'id', r ->> 'agent_id', r ->> 'user_id'),
    coalesce(r ->> 'title', r ->> 'name', r ->> 'label', r ->> 'source', r ->> 'number', r ->> 'amount', '')
      || case when r ? 'status' then ' [' || (r ->> 'status') || ']' else '' end
  );
  return null;
end $$;

-- Permissions: the server only, like every other table ------------------------------
do $$
declare t text;
begin
  foreach t in array array['proposals','agreements','invoices','payments'] loop
    execute format('create trigger audit after insert or update or delete on public.%I for each row execute function public.write_audit()', t);
  end loop;
  foreach t in array array['meetings','proposals','agreements','checklist_items','reports','invoices','payments'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;
revoke execute on function public.guard_invoice(), public.guard_payment(), public.write_audit() from public, anon, authenticated;

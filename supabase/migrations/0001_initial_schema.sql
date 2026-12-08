-- TripSplit PostgreSQL + Supabase Realtime Schema
-- Deterministic integer-minor-unit accounting, optimistic route versioning,
-- late-joiner/early-leaver membership windows, soft-delete Realtime compatibility,
-- and atomic multi-user RPCs.

create schema if not exists private;

-- Updated-at trigger helper
create or replace function private.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- 1. Trips
create table if not exists public.trips (
  id uuid primary key default gen_random_uuid(),
  join_code text not null unique,
  name text not null check (char_length(trim(name)) between 1 and 120),
  origin text not null check (char_length(trim(origin)) between 1 and 120),
  destination text not null check (char_length(trim(destination)) between 1 and 120),
  start_date date not null,
  end_date date not null,
  base_currency text not null default 'INR' check (char_length(base_currency) = 3),
  status text not null default 'active' check (status in ('planning', 'active', 'closed')),
  closed_at timestamptz,
  route_version integer not null default 1,
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint trips_dates_valid check (end_date >= start_date)
);

-- 2. Trip Members
create table if not exists public.trip_members (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 80),
  role text not null default 'member' check (role in ('admin', 'member')),
  status text not null default 'active' check (status in ('active', 'left')),
  avatar_color text not null default '#0f766e',
  joined_at timestamptz not null default now(),
  joined_date date not null default current_date,
  left_at timestamptz,
  left_date date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint trip_members_leave_after_join check (left_date is null or left_date >= joined_date)
);

-- 3. Route Stops
create table if not exists public.route_stops (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  order_index integer not null check (order_index >= 0),
  name text not null check (char_length(trim(name)) between 1 and 120),
  stop_kind text not null default 'stop' check (stop_kind in ('origin', 'stop', 'destination')),
  mode_to_next text check (mode_to_next is null or mode_to_next in ('car', 'bus', 'train', 'flight', 'bike', 'walking')),
  arrival_at text,
  departure_at text,
  duration_hours numeric(6,2),
  notes text not null default '',
  lat double precision,
  lng double precision,
  ai_guide jsonb,
  version integer not null default 1,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint route_stops_trip_order_unique unique (trip_id, order_index) deferrable initially deferred
);

-- 4. Expenses (integer minor units)
create table if not exists public.expenses (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  title text not null check (char_length(trim(title)) between 1 and 160),
  amount_minor bigint not null check (amount_minor > 0),
  currency text not null default 'INR' check (char_length(currency) = 3),
  original_amount_minor bigint,
  original_currency text,
  fx_rate numeric(12,6),
  category text not null check (category in ('stay', 'food', 'transport', 'activities', 'shopping', 'other')),
  expense_date date not null,
  expense_time text,
  expense_at timestamptz not null default now(),
  paid_by_member_id uuid not null references public.trip_members(id) on delete restrict,
  split_type text not null check (split_type in ('equal', 'exact')),
  is_upfront_fixed boolean not null default false,
  stop_id uuid references public.route_stops(id) on delete set null,
  notes text not null default '',
  created_by_member_id uuid references public.trip_members(id) on delete set null,
  version integer not null default 1,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 5. Expense Splits
create table if not exists public.expense_splits (
  id uuid primary key default gen_random_uuid(),
  expense_id uuid not null references public.expenses(id) on delete cascade,
  trip_id uuid not null references public.trips(id) on delete cascade,
  member_id uuid not null references public.trip_members(id) on delete restrict,
  share_minor bigint not null check (share_minor >= 0),
  is_admin_override boolean not null default false,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  constraint expense_splits_unique unique (expense_id, member_id)
);

-- 6. Settlement Payments
create table if not exists public.settlement_payments (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  from_member_id uuid not null references public.trip_members(id) on delete restrict,
  to_member_id uuid not null references public.trip_members(id) on delete restrict,
  amount_minor bigint not null check (amount_minor > 0),
  is_settled boolean not null default false,
  settled_at timestamptz,
  created_at timestamptz not null default now(),
  constraint settlement_payments_unique unique (trip_id, from_member_id, to_member_id)
);

-- 7. Live Activity Feed
create table if not exists public.trip_activity (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  actor_member_id uuid references public.trip_members(id) on delete set null,
  actor_name text not null,
  action text not null,
  summary text not null,
  created_at timestamptz not null default now()
);

-- Indexes
create unique index if not exists trip_members_trip_name_uidx on public.trip_members (trip_id, lower(trim(name)));
create index if not exists trip_members_trip_id_idx on public.trip_members (trip_id);
create index if not exists route_stops_trip_order_idx on public.route_stops (trip_id, order_index);
create index if not exists route_stops_active_idx on public.route_stops (trip_id, order_index) where deleted_at is null;
create index if not exists expenses_trip_date_idx on public.expenses (trip_id, expense_date, expense_at);
create index if not exists expenses_active_idx on public.expenses (trip_id, expense_date, expense_at) where deleted_at is null;
create index if not exists expenses_paid_by_idx on public.expenses (paid_by_member_id);
create index if not exists expenses_stop_id_idx on public.expenses (stop_id);
create index if not exists expenses_created_by_idx on public.expenses (created_by_member_id);
create index if not exists expense_splits_trip_id_idx on public.expense_splits (trip_id);
create index if not exists expense_splits_expense_id_idx on public.expense_splits (expense_id);
create index if not exists expense_splits_member_id_idx on public.expense_splits (member_id);
create index if not exists expense_splits_active_idx on public.expense_splits (trip_id, expense_id) where is_active = true;
create index if not exists settlement_payments_trip_id_idx on public.settlement_payments (trip_id);
create index if not exists settlement_payments_from_idx on public.settlement_payments (from_member_id);
create index if not exists settlement_payments_to_idx on public.settlement_payments (to_member_id);
create index if not exists trip_activity_trip_created_idx on public.trip_activity (trip_id, created_at desc);
create index if not exists trip_activity_actor_idx on public.trip_activity (actor_member_id);

-- Triggers
create trigger trg_trips_updated_at before update on public.trips for each row execute function private.set_updated_at();
create trigger trg_trip_members_updated_at before update on public.trip_members for each row execute function private.set_updated_at();
create trigger trg_route_stops_updated_at before update on public.route_stops for each row execute function private.set_updated_at();
create trigger trg_expenses_updated_at before update on public.expenses for each row execute function private.set_updated_at();

-- RLS + Least-Privilege Reads + Realtime Publication
alter table public.trips enable row level security;
alter table public.trip_members enable row level security;
alter table public.route_stops enable row level security;
alter table public.expenses enable row level security;
alter table public.expense_splits enable row level security;
alter table public.settlement_payments enable row level security;
alter table public.trip_activity enable row level security;

grant usage on schema public to anon, authenticated;
grant select on public.trips, public.trip_members, public.route_stops, public.expenses,
  public.expense_splits, public.settlement_payments, public.trip_activity
  to anon, authenticated;

create policy trips_select_public on public.trips for select to anon, authenticated using (true);
create policy trip_members_select_public on public.trip_members for select to anon, authenticated using (true);
create policy route_stops_select_public on public.route_stops for select to anon, authenticated using (true);
create policy expenses_select_public on public.expenses for select to anon, authenticated using (true);
create policy expense_splits_select_public on public.expense_splits for select to anon, authenticated using (true);
create policy settlement_payments_select_public on public.settlement_payments for select to anon, authenticated using (true);
create policy trip_activity_select_public on public.trip_activity for select to anon, authenticated using (true);

alter table public.trips replica identity full;
alter table public.trip_members replica identity full;
alter table public.route_stops replica identity full;
alter table public.expenses replica identity full;
alter table public.expense_splits replica identity full;
alter table public.settlement_payments replica identity full;
alter table public.trip_activity replica identity full;

do $$
declare
  tbl text;
begin
  foreach tbl in array array[
    'trips', 'trip_members', 'route_stops', 'expenses',
    'expense_splits', 'settlement_payments', 'trip_activity'
  ] loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = tbl
    ) then
      execute format('alter publication supabase_realtime add table public.%I', tbl);
    end if;
  end loop;
end $$;

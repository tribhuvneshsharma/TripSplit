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

-- 8. Atomic Security-Definer RPCs & Permissions

create or replace function private.rebalance_stop_kinds(p_trip_id uuid)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_max_idx integer;
begin
  select max(order_index) into v_max_idx
  from public.route_stops
  where trip_id = p_trip_id and deleted_at is null;

  if v_max_idx is null then
    return;
  end if;

  update public.route_stops
  set
    stop_kind = case
      when order_index = 0 then 'origin'
      when order_index = v_max_idx then 'destination'
      else 'stop'
    end,
    mode_to_next = case
      when order_index = v_max_idx then null
      else coalesce(mode_to_next, 'car')
    end
  where trip_id = p_trip_id and deleted_at is null;
end;
$$;

create or replace function public.rpc_create_trip(
  p_join_code text,
  p_name text,
  p_origin text,
  p_destination text,
  p_start_date date,
  p_end_date date,
  p_base_currency text,
  p_admin_name text,
  p_admin_color text default '#0f766e',
  p_initial_mode text default 'train',
  p_origin_lat double precision default null,
  p_origin_lng double precision default null,
  p_dest_lat double precision default null,
  p_dest_lng double precision default null,
  p_is_demo boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_trip public.trips;
  v_admin public.trip_members;
  v_mode text;
begin
  v_mode := coalesce(nullif(trim(p_initial_mode), ''), 'train');

  insert into public.trips (
    join_code, name, origin, destination, start_date, end_date,
    base_currency, status, is_demo
  ) values (
    upper(trim(p_join_code)),
    trim(p_name),
    trim(p_origin),
    trim(p_destination),
    p_start_date,
    p_end_date,
    upper(trim(p_base_currency)),
    'active',
    coalesce(p_is_demo, false)
  )
  returning * into v_trip;

  insert into public.trip_members (
    trip_id, name, role, status, avatar_color, joined_at, joined_date
  ) values (
    v_trip.id,
    trim(p_admin_name),
    'admin',
    'active',
    coalesce(nullif(trim(p_admin_color), ''), '#0f766e'),
    case
      when p_start_date < current_date then (p_start_date::text || 'T00:00:00Z')::timestamptz
      else now()
    end,
    p_start_date
  )
  returning * into v_admin;

  insert into public.route_stops (
    trip_id, order_index, name, stop_kind, mode_to_next,
    departure_at, lat, lng, notes
  ) values
    (
      v_trip.id, 0, trim(p_origin), 'origin', v_mode,
      to_char(p_start_date, 'YYYY-MM-DD') || 'T08:00',
      p_origin_lat, p_origin_lng, 'Trip starting point'
    ),
    (
      v_trip.id, 1, trim(p_destination), 'destination', null,
      null,
      p_dest_lat, p_dest_lng, 'Final destination'
    );

  insert into public.trip_activity (
    trip_id, actor_member_id, actor_name, action, summary
  ) values (
    v_trip.id, v_admin.id, v_admin.name, 'trip_created',
    v_admin.name || ' created "' || v_trip.name || '" (' || v_trip.origin || ' → ' || v_trip.destination || ')'
  );

  return jsonb_build_object(
    'trip', to_jsonb(v_trip),
    'member', to_jsonb(v_admin)
  );
end;
$$;

create or replace function public.rpc_join_trip(
  p_join_code text,
  p_member_name text,
  p_avatar_color text default '#2563eb',
  p_joined_date date default null,
  p_joined_at timestamptz default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_trip public.trips;
  v_member public.trip_members;
  v_effective_at timestamptz;
  v_effective_date date;
begin
  select * into v_trip
  from public.trips
  where upper(join_code) = upper(trim(p_join_code))
  for share;

  if not found then
    raise exception 'TRIP_NOT_FOUND';
  end if;

  select * into v_member
  from public.trip_members
  where trip_id = v_trip.id
    and lower(trim(name)) = lower(trim(p_member_name));

  if found then
    return jsonb_build_object(
      'trip', to_jsonb(v_trip),
      'member', to_jsonb(v_member),
      'existing', true
    );
  end if;

  if v_trip.status = 'closed' then
    raise exception 'TRIP_CLOSED';
  end if;

  v_effective_at := coalesce(p_joined_at, now());
  v_effective_date := coalesce(p_joined_date, greatest(v_trip.start_date, current_date));

  insert into public.trip_members (
    trip_id, name, role, status, avatar_color, joined_at, joined_date
  ) values (
    v_trip.id,
    trim(p_member_name),
    'member',
    'active',
    coalesce(nullif(trim(p_avatar_color), ''), '#2563eb'),
    v_effective_at,
    v_effective_date
  )
  returning * into v_member;

  insert into public.trip_activity (
    trip_id, actor_member_id, actor_name, action, summary
  ) values (
    v_trip.id, v_member.id, v_member.name, 'member_joined',
    v_member.name || ' joined the trip on ' || to_char(v_member.joined_date, 'YYYY-MM-DD')
  );

  return jsonb_build_object(
    'trip', to_jsonb(v_trip),
    'member', to_jsonb(v_member),
    'existing', false
  );
end;
$$;

create or replace function public.rpc_update_trip(
  p_trip_id uuid,
  p_join_code text,
  p_actor_member_id uuid,
  p_name text default null,
  p_status text default null,
  p_start_date date default null,
  p_end_date date default null
)
returns public.trips
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_trip public.trips;
  v_actor public.trip_members;
begin
  select * into v_trip from public.trips
  where id = p_trip_id and upper(join_code) = upper(trim(p_join_code))
  for update;
  if not found then raise exception 'TRIP_NOT_FOUND'; end if;

  select * into v_actor from public.trip_members
  where id = p_actor_member_id and trip_id = p_trip_id;
  if not found or v_actor.role <> 'admin' then
    raise exception 'ADMIN_REQUIRED';
  end if;

  update public.trips
  set
    name = coalesce(nullif(trim(p_name), ''), name),
    status = coalesce(p_status, status),
    closed_at = case
      when p_status = 'closed' then coalesce(closed_at, now())
      when p_status in ('active', 'planning') then null
      else closed_at
    end,
    start_date = coalesce(p_start_date, start_date),
    end_date = coalesce(p_end_date, end_date)
  where id = p_trip_id
  returning * into v_trip;

  if p_status is not null then
    insert into public.trip_activity (trip_id, actor_member_id, actor_name, action, summary)
    values (
      p_trip_id, v_actor.id, v_actor.name,
      case when p_status = 'closed' then 'trip_closed' else 'trip_updated' end,
      v_actor.name || case when p_status = 'closed' then ' closed the trip for final settlement' else ' updated trip status to ' || p_status end
    );
  end if;

  return v_trip;
end;
$$;

create or replace function public.rpc_update_member(
  p_trip_id uuid,
  p_join_code text,
  p_actor_member_id uuid,
  p_target_member_id uuid,
  p_status text default null,
  p_role text default null,
  p_joined_date date default null,
  p_joined_at timestamptz default null,
  p_left_date date default null,
  p_left_at timestamptz default null
)
returns public.trip_members
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_trip public.trips;
  v_actor public.trip_members;
  v_target public.trip_members;
  v_admin_count integer;
begin
  select * into v_trip from public.trips
  where id = p_trip_id and upper(join_code) = upper(trim(p_join_code))
  for update;
  if not found then raise exception 'TRIP_NOT_FOUND'; end if;

  select * into v_actor from public.trip_members
  where id = p_actor_member_id and trip_id = p_trip_id;
  if not found or v_actor.role <> 'admin' then
    raise exception 'ADMIN_REQUIRED';
  end if;

  select * into v_target from public.trip_members
  where id = p_target_member_id and trip_id = p_trip_id
  for update;
  if not found then raise exception 'MEMBER_NOT_FOUND'; end if;

  if p_role = 'member' and v_target.role = 'admin' then
    select count(*) into v_admin_count
    from public.trip_members
    where trip_id = p_trip_id and role = 'admin';
    if v_admin_count <= 1 then
      raise exception 'LAST_ADMIN';
    end if;
  end if;

  update public.trip_members
  set
    status = coalesce(p_status, status),
    role = coalesce(p_role, role),
    joined_date = coalesce(p_joined_date, joined_date),
    joined_at = coalesce(p_joined_at, joined_at),
    left_date = case
      when p_status = 'active' then null
      when p_status = 'left' then coalesce(p_left_date, current_date)
      else coalesce(p_left_date, left_date)
    end,
    left_at = case
      when p_status = 'active' then null
      when p_status = 'left' then coalesce(p_left_at, now())
      else coalesce(p_left_at, left_at)
    end
  where id = p_target_member_id
  returning * into v_target;

  insert into public.trip_activity (trip_id, actor_member_id, actor_name, action, summary)
  values (
    p_trip_id, v_actor.id, v_actor.name, 'member_updated',
    case
      when p_status = 'left' then v_actor.name || ' marked ' || v_target.name || ' as left/inactive'
      when p_status = 'active' then v_actor.name || ' reactivated ' || v_target.name
      when p_role is not null then v_actor.name || ' changed ' || v_target.name || '''s role to ' || v_target.role
      else v_actor.name || ' updated timeline for ' || v_target.name
    end
  );

  return v_target;
end;
$$;

create or replace function public.rpc_insert_route_stop(
  p_trip_id uuid,
  p_join_code text,
  p_actor_member_id uuid,
  p_expected_route_version integer,
  p_insert_index integer,
  p_name text,
  p_mode_to_next text default 'car',
  p_arrival_at text default null,
  p_departure_at text default null,
  p_duration_hours numeric default null,
  p_notes text default '',
  p_lat double precision default null,
  p_lng double precision default null,
  p_prev_mode_to_next text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_trip public.trips;
  v_actor public.trip_members;
  v_count integer;
  v_idx integer;
  v_stop public.route_stops;
begin
  select * into v_trip from public.trips
  where id = p_trip_id and upper(join_code) = upper(trim(p_join_code))
  for update;
  if not found then raise exception 'TRIP_NOT_FOUND'; end if;

  if v_trip.status = 'closed' then raise exception 'TRIP_CLOSED'; end if;

  select * into v_actor from public.trip_members
  where id = p_actor_member_id and trip_id = p_trip_id;
  if not found then raise exception 'MEMBER_REQUIRED'; end if;

  if p_expected_route_version is not null and v_trip.route_version <> p_expected_route_version then
    raise exception 'VERSION_CONFLICT';
  end if;

  select count(*) into v_count from public.route_stops where trip_id = p_trip_id and deleted_at is null;
  v_idx := greatest(0, least(coalesce(p_insert_index, v_count), v_count));

  update public.route_stops
  set order_index = order_index + 1,
      version = version + 1
  where trip_id = p_trip_id and deleted_at is null and order_index >= v_idx;

  if v_idx > 0 and p_prev_mode_to_next is not null then
    update public.route_stops
    set mode_to_next = p_prev_mode_to_next,
        version = version + 1
    where trip_id = p_trip_id and deleted_at is null and order_index = v_idx - 1;
  end if;

  insert into public.route_stops (
    trip_id, order_index, name, stop_kind, mode_to_next,
    arrival_at, departure_at, duration_hours, notes, lat, lng
  ) values (
    p_trip_id, v_idx, trim(p_name), 'stop',
    coalesce(nullif(trim(p_mode_to_next), ''), 'car'),
    p_arrival_at, p_departure_at, p_duration_hours, coalesce(p_notes, ''),
    p_lat, p_lng
  )
  returning * into v_stop;

  perform private.rebalance_stop_kinds(p_trip_id);

  update public.trips
  set route_version = route_version + 1
  where id = p_trip_id
  returning * into v_trip;

  select * into v_stop from public.route_stops where id = v_stop.id;

  insert into public.trip_activity (trip_id, actor_member_id, actor_name, action, summary)
  values (
    p_trip_id, v_actor.id, v_actor.name, 'stop_added',
    v_actor.name || ' added stop "' || v_stop.name || '" at position #' || (v_stop.order_index + 1)
  );

  return jsonb_build_object('stop', to_jsonb(v_stop), 'route_version', v_trip.route_version);
end;
$$;

create or replace function public.rpc_update_route_stop(
  p_trip_id uuid,
  p_join_code text,
  p_actor_member_id uuid,
  p_stop_id uuid,
  p_expected_version integer default null,
  p_name text default null,
  p_mode_to_next text default null,
  p_clear_mode boolean default false,
  p_arrival_at text default null,
  p_departure_at text default null,
  p_duration_hours numeric default null,
  p_notes text default null,
  p_lat double precision default null,
  p_lng double precision default null,
  p_ai_guide jsonb default null
)
returns public.route_stops
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_trip public.trips;
  v_actor public.trip_members;
  v_stop public.route_stops;
  v_old_mode text;
begin
  select * into v_trip from public.trips
  where id = p_trip_id and upper(join_code) = upper(trim(p_join_code))
  for update;
  if not found then raise exception 'TRIP_NOT_FOUND'; end if;

  if v_trip.status = 'closed' and (
    p_name is not null or p_mode_to_next is not null or p_clear_mode or
    p_arrival_at is not null or p_departure_at is not null or
    p_duration_hours is not null or p_notes is not null
  ) then
    raise exception 'TRIP_CLOSED';
  end if;

  select * into v_actor from public.trip_members
  where id = p_actor_member_id and trip_id = p_trip_id;
  if not found then raise exception 'MEMBER_REQUIRED'; end if;

  select * into v_stop from public.route_stops
  where id = p_stop_id and trip_id = p_trip_id
  for update;
  if not found then raise exception 'STOP_NOT_FOUND'; end if;

  if p_expected_version is not null and v_stop.version <> p_expected_version then
    raise exception 'VERSION_CONFLICT';
  end if;

  v_old_mode := v_stop.mode_to_next;

  update public.route_stops
  set
    name = coalesce(nullif(trim(p_name), ''), name),
    mode_to_next = case
      when p_clear_mode then null
      when p_mode_to_next is not null then p_mode_to_next
      else mode_to_next
    end,
    arrival_at = coalesce(p_arrival_at, arrival_at),
    departure_at = coalesce(p_departure_at, departure_at),
    duration_hours = coalesce(p_duration_hours, duration_hours),
    notes = coalesce(p_notes, notes),
    lat = coalesce(p_lat, lat),
    lng = coalesce(p_lng, lng),
    ai_guide = coalesce(p_ai_guide, ai_guide),
    version = version + 1
  where id = p_stop_id
  returning * into v_stop;

  perform private.rebalance_stop_kinds(p_trip_id);
  select * into v_stop from public.route_stops where id = p_stop_id;

  update public.trips set route_version = route_version + 1 where id = p_trip_id;

  if p_mode_to_next is not null and p_mode_to_next is distinct from v_old_mode then
    insert into public.trip_activity (trip_id, actor_member_id, actor_name, action, summary)
    values (
      p_trip_id, v_actor.id, v_actor.name, 'travel_mode_changed',
      v_actor.name || ' changed travel mode from ' || v_stop.name || ' to ' || coalesce(v_stop.mode_to_next, 'none')
    );
  elsif p_name is not null or p_notes is not null or p_arrival_at is not null or p_departure_at is not null then
    insert into public.trip_activity (trip_id, actor_member_id, actor_name, action, summary)
    values (
      p_trip_id, v_actor.id, v_actor.name, 'stop_updated',
      v_actor.name || ' updated stop "' || v_stop.name || '"'
    );
  end if;

  return v_stop;
end;
$$;

create or replace function public.rpc_reorder_route_stops(
  p_trip_id uuid,
  p_join_code text,
  p_actor_member_id uuid,
  p_expected_route_version integer,
  p_ordered_stop_ids uuid[]
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_trip public.trips;
  v_actor public.trip_members;
  v_db_count integer;
  v_match_count integer;
  v_idx integer;
  v_sid uuid;
begin
  select * into v_trip from public.trips
  where id = p_trip_id and upper(join_code) = upper(trim(p_join_code))
  for update;
  if not found then raise exception 'TRIP_NOT_FOUND'; end if;

  if v_trip.status = 'closed' then raise exception 'TRIP_CLOSED'; end if;

  select * into v_actor from public.trip_members
  where id = p_actor_member_id and trip_id = p_trip_id;
  if not found then raise exception 'MEMBER_REQUIRED'; end if;

  if p_expected_route_version is not null and v_trip.route_version <> p_expected_route_version then
    raise exception 'VERSION_CONFLICT';
  end if;

  select count(*) into v_db_count from public.route_stops where trip_id = p_trip_id and deleted_at is null;
  select count(distinct id) into v_match_count
  from public.route_stops
  where trip_id = p_trip_id and deleted_at is null and id = any(p_ordered_stop_ids);

  if v_db_count <> array_length(p_ordered_stop_ids, 1) or v_match_count <> v_db_count then
    raise exception 'INVALID_STOP_SET';
  end if;

  v_idx := 0;
  foreach v_sid in array p_ordered_stop_ids loop
    update public.route_stops
    set order_index = v_idx,
        version = version + 1
    where id = v_sid and trip_id = p_trip_id and deleted_at is null;
    v_idx := v_idx + 1;
  end loop;

  perform private.rebalance_stop_kinds(p_trip_id);

  update public.trips
  set route_version = route_version + 1
  where id = p_trip_id
  returning route_version into v_idx;

  insert into public.trip_activity (trip_id, actor_member_id, actor_name, action, summary)
  values (
    p_trip_id, v_actor.id, v_actor.name, 'route_reordered',
    v_actor.name || ' reordered the trip route'
  );

  return v_idx;
end;
$$;

create or replace function public.rpc_delete_route_stop(
  p_trip_id uuid,
  p_join_code text,
  p_actor_member_id uuid,
  p_stop_id uuid,
  p_expected_route_version integer
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_trip public.trips;
  v_actor public.trip_members;
  v_stop public.route_stops;
  v_count integer;
  v_archive_idx integer;
  v_new_ver integer;
begin
  select * into v_trip from public.trips
  where id = p_trip_id and upper(join_code) = upper(trim(p_join_code))
  for update;
  if not found then raise exception 'TRIP_NOT_FOUND'; end if;

  if v_trip.status = 'closed' then raise exception 'TRIP_CLOSED'; end if;

  select * into v_actor from public.trip_members
  where id = p_actor_member_id and trip_id = p_trip_id;
  if not found then raise exception 'MEMBER_REQUIRED'; end if;

  if p_expected_route_version is not null and v_trip.route_version <> p_expected_route_version then
    raise exception 'VERSION_CONFLICT';
  end if;

  select count(*) into v_count from public.route_stops where trip_id = p_trip_id and deleted_at is null;
  if v_count <= 2 then
    raise exception 'MIN_TWO_STOPS_REQUIRED';
  end if;

  select * into v_stop from public.route_stops
  where id = p_stop_id and trip_id = p_trip_id and deleted_at is null;
  if not found then raise exception 'STOP_NOT_FOUND'; end if;

  select coalesce(max(order_index), 999999) + 1 into v_archive_idx
  from public.route_stops
  where trip_id = p_trip_id and order_index >= 1000000;

  update public.route_stops
  set deleted_at = now(),
      order_index = v_archive_idx,
      version = version + 1
  where id = p_stop_id;

  update public.route_stops
  set order_index = order_index - 1,
      version = version + 1
  where trip_id = p_trip_id and deleted_at is null and order_index > v_stop.order_index;

  perform private.rebalance_stop_kinds(p_trip_id);

  update public.trips
  set route_version = route_version + 1
  where id = p_trip_id
  returning route_version into v_new_ver;

  insert into public.trip_activity (trip_id, actor_member_id, actor_name, action, summary)
  values (
    p_trip_id, v_actor.id, v_actor.name, 'stop_deleted',
    v_actor.name || ' removed stop "' || v_stop.name || '"'
  );

  return v_new_ver;
end;
$$;

create or replace function public.rpc_upsert_expense(
  p_trip_id uuid,
  p_join_code text,
  p_actor_member_id uuid,
  p_expense_id uuid,
  p_expected_version integer,
  p_title text,
  p_amount_minor bigint,
  p_currency text,
  p_category text,
  p_expense_date date,
  p_expense_time text,
  p_expense_at timestamptz,
  p_paid_by_member_id uuid,
  p_split_type text,
  p_is_upfront_fixed boolean,
  p_stop_id uuid,
  p_notes text,
  p_splits jsonb,
  p_original_amount_minor bigint default null,
  p_original_currency text default null,
  p_fx_rate numeric default null
)
returns public.expenses
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_trip public.trips;
  v_actor public.trip_members;
  v_expense public.expenses;
  v_split_sum bigint := 0;
  v_has_override boolean := false;
  v_item jsonb;
  v_member_id uuid;
  v_member_ids uuid[] := array[]::uuid[];
  v_share bigint;
  v_override boolean;
begin
  select * into v_trip from public.trips
  where id = p_trip_id and upper(join_code) = upper(trim(p_join_code))
  for share;
  if not found then raise exception 'TRIP_NOT_FOUND'; end if;

  if v_trip.status = 'closed' then raise exception 'TRIP_CLOSED'; end if;

  select * into v_actor from public.trip_members
  where id = p_actor_member_id and trip_id = p_trip_id;
  if not found then raise exception 'MEMBER_REQUIRED'; end if;

  if not exists (
    select 1 from public.trip_members
    where id = p_paid_by_member_id and trip_id = p_trip_id
  ) then
    raise exception 'INVALID_PAYER';
  end if;

  if jsonb_typeof(p_splits) <> 'array' or jsonb_array_length(p_splits) = 0 then
    raise exception 'SPLITS_REQUIRED';
  end if;

  for v_item in select * from jsonb_array_elements(p_splits) loop
    v_member_id := (v_item->>'member_id')::uuid;
    v_share := (v_item->>'share_minor')::bigint;
    v_override := coalesce((v_item->>'is_admin_override')::boolean, false);

    if v_share < 0 then
      raise exception 'NEGATIVE_SPLIT';
    end if;

    if not exists (
      select 1 from public.trip_members where id = v_member_id and trip_id = p_trip_id
    ) then
      raise exception 'INVALID_SPLIT_MEMBER';
    end if;

    if v_override then
      v_has_override := true;
    end if;

    v_member_ids := array_append(v_member_ids, v_member_id);
    v_split_sum := v_split_sum + v_share;
  end loop;

  if v_has_override and v_actor.role <> 'admin' then
    raise exception 'ADMIN_OVERRIDE_REQUIRED';
  end if;

  if v_split_sum <> p_amount_minor then
    raise exception 'SPLIT_SUM_MISMATCH';
  end if;

  if p_expense_id is null then
    insert into public.expenses (
      trip_id, title, amount_minor, currency, original_amount_minor, original_currency, fx_rate,
      category, expense_date, expense_time, expense_at, paid_by_member_id, split_type,
      is_upfront_fixed, stop_id, notes, created_by_member_id
    ) values (
      p_trip_id, trim(p_title), p_amount_minor, upper(trim(p_currency)),
      p_original_amount_minor, p_original_currency, p_fx_rate,
      p_category, p_expense_date, p_expense_time, coalesce(p_expense_at, now()),
      p_paid_by_member_id, p_split_type, coalesce(p_is_upfront_fixed, false),
      p_stop_id, coalesce(p_notes, ''), v_actor.id
    )
    returning * into v_expense;
  else
    select * into v_expense from public.expenses
    where id = p_expense_id and trip_id = p_trip_id and deleted_at is null
    for update;
    if not found then raise exception 'EXPENSE_NOT_FOUND'; end if;

    if p_expected_version is not null and v_expense.version <> p_expected_version then
      raise exception 'VERSION_CONFLICT';
    end if;

    update public.expenses
    set
      title = trim(p_title),
      amount_minor = p_amount_minor,
      currency = upper(trim(p_currency)),
      original_amount_minor = p_original_amount_minor,
      original_currency = p_original_currency,
      fx_rate = p_fx_rate,
      category = p_category,
      expense_date = p_expense_date,
      expense_time = p_expense_time,
      expense_at = coalesce(p_expense_at, expense_at),
      paid_by_member_id = p_paid_by_member_id,
      split_type = p_split_type,
      is_upfront_fixed = coalesce(p_is_upfront_fixed, false),
      stop_id = p_stop_id,
      notes = coalesce(p_notes, ''),
      version = version + 1
    where id = p_expense_id
    returning * into v_expense;

    update public.expense_splits
    set is_active = false, share_minor = 0
    where expense_id = v_expense.id and not (member_id = any(v_member_ids));
  end if;

  for v_item in select * from jsonb_array_elements(p_splits) loop
    insert into public.expense_splits (
      expense_id, trip_id, member_id, share_minor, is_admin_override, is_active
    ) values (
      v_expense.id,
      p_trip_id,
      (v_item->>'member_id')::uuid,
      (v_item->>'share_minor')::bigint,
      coalesce((v_item->>'is_admin_override')::boolean, false),
      true
    )
    on conflict (expense_id, member_id)
    do update set
      share_minor = excluded.share_minor,
      is_admin_override = excluded.is_admin_override,
      is_active = true;
  end loop;

  insert into public.trip_activity (trip_id, actor_member_id, actor_name, action, summary)
  values (
    p_trip_id, v_actor.id, v_actor.name,
    case when p_expense_id is null then 'expense_added' else 'expense_updated' end,
    v_actor.name || case when p_expense_id is null then ' added "' else ' updated "' end || v_expense.title || '"'
  );

  return v_expense;
end;
$$;

create or replace function public.rpc_delete_expense(
  p_trip_id uuid,
  p_join_code text,
  p_actor_member_id uuid,
  p_expense_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_trip public.trips;
  v_actor public.trip_members;
  v_expense public.expenses;
begin
  select * into v_trip from public.trips
  where id = p_trip_id and upper(join_code) = upper(trim(p_join_code));
  if not found then raise exception 'TRIP_NOT_FOUND'; end if;

  if v_trip.status = 'closed' then raise exception 'TRIP_CLOSED'; end if;

  select * into v_actor from public.trip_members
  where id = p_actor_member_id and trip_id = p_trip_id;
  if not found then raise exception 'MEMBER_REQUIRED'; end if;

  select * into v_expense from public.expenses
  where id = p_expense_id and trip_id = p_trip_id and deleted_at is null
  for update;
  if not found then raise exception 'EXPENSE_NOT_FOUND'; end if;

  if v_actor.role <> 'admin' and v_expense.created_by_member_id <> v_actor.id and v_expense.paid_by_member_id <> v_actor.id then
    raise exception 'ADMIN_OR_OWNER_REQUIRED';
  end if;

  update public.expenses set deleted_at = now(), version = version + 1 where id = p_expense_id;
  update public.expense_splits set is_active = false, share_minor = 0 where expense_id = p_expense_id;

  insert into public.trip_activity (trip_id, actor_member_id, actor_name, action, summary)
  values (
    p_trip_id, v_actor.id, v_actor.name, 'expense_deleted',
    v_actor.name || ' deleted expense "' || v_expense.title || '"'
  );

  return true;
end;
$$;

grant execute on function public.rpc_delete_route_stop(uuid, text, uuid, uuid, integer) to anon, authenticated;
grant execute on function public.rpc_upsert_expense(uuid, text, uuid, uuid, integer, text, bigint, text, text, date, text, timestamptz, uuid, text, boolean, uuid, text, jsonb, bigint, text, numeric) to anon, authenticated;
grant execute on function public.rpc_delete_expense(uuid, text, uuid, uuid) to anon, authenticated;

create or replace function public.rpc_toggle_settlement_paid(
  p_trip_id uuid,
  p_join_code text,
  p_actor_member_id uuid,
  p_from_member_id uuid,
  p_to_member_id uuid,
  p_amount_minor bigint,
  p_is_settled boolean
)
returns public.settlement_payments
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_trip public.trips;
  v_actor public.trip_members;
  v_row public.settlement_payments;
begin
  select * into v_trip from public.trips
  where id = p_trip_id and upper(join_code) = upper(trim(p_join_code));
  if not found then raise exception 'TRIP_NOT_FOUND'; end if;

  select * into v_actor from public.trip_members
  where id = p_actor_member_id and trip_id = p_trip_id;
  if not found then raise exception 'MEMBER_REQUIRED'; end if;

  insert into public.settlement_payments (
    trip_id, from_member_id, to_member_id, amount_minor, is_settled, settled_at
  ) values (
    p_trip_id, p_from_member_id, p_to_member_id, p_amount_minor,
    p_is_settled, case when p_is_settled then now() else null end
  )
  on conflict (trip_id, from_member_id, to_member_id)
  do update set
    amount_minor = excluded.amount_minor,
    is_settled = excluded.is_settled,
    settled_at = case when excluded.is_settled then now() else null end
  returning * into v_row;

  insert into public.trip_activity (trip_id, actor_member_id, actor_name, action, summary)
  values (
    p_trip_id, v_actor.id, v_actor.name, 'settlement_toggled',
    v_actor.name || case when p_is_settled then ' marked a settlement payment as settled' else ' reopened a settlement payment' end
  );

  return v_row;
end;
$$;

grant execute on function public.rpc_create_trip(text, text, text, text, date, date, text, text, text, text, double precision, double precision, double precision, double precision, boolean) to anon, authenticated;
grant execute on function public.rpc_join_trip(text, text, text, date, timestamptz) to anon, authenticated;
grant execute on function public.rpc_update_trip(uuid, text, uuid, text, text, date, date) to anon, authenticated;
grant execute on function public.rpc_update_member(uuid, text, uuid, uuid, text, text, date, timestamptz, date, timestamptz) to anon, authenticated;
grant execute on function public.rpc_insert_route_stop(uuid, text, uuid, integer, integer, text, text, text, text, numeric, text, double precision, double precision, text) to anon, authenticated;
grant execute on function public.rpc_update_route_stop(uuid, text, uuid, uuid, integer, text, text, boolean, text, text, numeric, text, double precision, double precision, jsonb) to anon, authenticated;
grant execute on function public.rpc_reorder_route_stops(uuid, text, uuid, integer, uuid[]) to anon, authenticated;
grant execute on function public.rpc_toggle_settlement_paid(uuid, text, uuid, uuid, uuid, bigint, boolean) to anon, authenticated;

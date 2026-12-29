create table if not exists relay_settings (
  id int primary key default 1 check (id = 1),
  onboarding_kobo int not null default 200000,
  upload_kobo_per_min int not null default 2000,
  view_kobo_per_min int not null default 500,
  platform_percent int not null default 15,
  regional_lock boolean not null default false,
  city_notify text not null default 'unit',
  remote_notify text not null default 'ward'
);

insert into relay_settings (id) values (1) on conflict (id) do nothing;

create table if not exists staff (
  user_id text primary key,
  email text not null default '',
  privileges text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists staff_invites (
  email text primary key,
  privileges text not null
);

create table if not exists members (
  user_id text primary key,
  display_name text not null default '',
  role text not null default 'receiver',
  ward_id text not null default '',
  polling_unit_id text not null default '',
  area_kind text not null default 'city',
  visible boolean not null default false,
  onboarded boolean not null default false,
  wallet_kobo int not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists payments (
  id serial primary key,
  user_id text not null,
  reference text not null unique,
  purpose text not null,
  amount_kobo int not null,
  status text not null default 'pending',
  meta text not null default '{}',
  created_at timestamptz not null default now()
);

create table if not exists sponsorships (
  id serial primary key,
  sponsor_id text not null,
  polling_unit_id text not null,
  ward_id text not null,
  mode text not null,
  amount_kobo int not null,
  lock_kobo int not null default 0,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  status text not null default 'open',
  locked_by text,
  platform_percent int not null,
  rating int,
  created_at timestamptz not null default now()
);

create table if not exists bonds (
  id serial primary key,
  user_id text not null,
  polling_unit_id text not null,
  ward_id text not null default '',
  amount_kobo int not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  note text not null default '',
  status text not null default 'held',
  created_at timestamptz not null default now()
);

create table if not exists camera_groups (
  id serial primary key,
  owner_id text not null,
  polling_unit_id text not null,
  title text not null,
  credit_kobo int not null default 0,
  pool_kobo int not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists group_members (
  group_id int not null,
  user_id text not null,
  primary key (group_id, user_id)
);

create table if not exists group_messages (
  id serial primary key,
  group_id int not null,
  user_id text not null,
  body text not null,
  created_at timestamptz not null default now()
);

create table if not exists sessions (
  id serial primary key,
  user_id text not null,
  kind text not null,
  polling_unit_id text not null,
  started_at timestamptz not null default now(),
  stopped_at timestamptz,
  minutes int,
  amount_kobo int
);

create table if not exists positions (
  id serial primary key,
  user_id text not null,
  polling_unit_id text not null,
  lat double precision not null,
  lng double precision not null,
  kind text not null,
  visible boolean not null,
  created_at timestamptz not null default now()
);

create table if not exists notifications (
  id serial primary key,
  user_id text not null,
  body text not null,
  created_at timestamptz not null default now()
);

create table if not exists lock_overrides (
  scope text primary key,
  locked boolean not null
);

create index if not exists sponsorships_pu_idx on sponsorships (polling_unit_id, status);
create index if not exists positions_user_idx on positions (user_id, id desc);
create index if not exists notifications_user_idx on notifications (user_id, id desc);

alter table relay_settings add column if not exists fx_kobo_per_usd int not null default 160000;
alter table relay_settings add column if not exists daily_ceiling_usd_cents int not null default 50000;
alter table relay_settings add column if not exists settlement_days int not null default 2;
alter table relay_settings add column if not exists upload_usd_480_cents int not null default 1;
alter table relay_settings add column if not exists upload_usd_540_cents int not null default 2;
alter table relay_settings add column if not exists upload_usd_720_cents int not null default 4;
alter table relay_settings add column if not exists upload_usd_1080_cents int not null default 8;
alter table relay_settings add column if not exists view_usd_480_cents int not null default 1;
alter table relay_settings add column if not exists view_usd_540_cents int not null default 1;
alter table relay_settings add column if not exists view_usd_720_cents int not null default 2;
alter table relay_settings add column if not exists view_usd_1080_cents int not null default 4;

create table if not exists ledger (
  id bigserial primary key,
  idempotency_key text not null unique,
  user_id text not null default '',
  account text not null,
  direction text not null,
  amount_kobo int not null,
  reason text not null,
  settled boolean not null default false,
  cogs_usd_cents int not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists day_cogs (
  day date primary key,
  usd_cents int not null default 0
);

alter table videos add column if not exists server_started_at timestamptz not null default now();
alter table videos add column if not exists device_started_at timestamptz;
alter table sessions add column if not exists last_meter_at timestamptz not null default now();

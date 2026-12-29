alter table relay_settings add column if not exists reseller_min_uses int not null default 3;
alter table relay_settings add column if not exists reseller_window_days int not null default 30;

create table if not exists reseller_codes (
  id serial primary key,
  user_id text not null,
  code text not null unique,
  status text not null default 'active',
  created_at timestamptz not null default now(),
  suspended_at timestamptz
);

create table if not exists reseller_redemptions (
  id serial primary key,
  code_id int not null references reseller_codes(id),
  user_id text not null,
  plan text not null,
  amount_kobo int not null,
  created_at timestamptz not null default now(),
  unique (code_id, user_id)
);

create index if not exists reseller_redemptions_code_idx on reseller_redemptions (code_id, created_at);

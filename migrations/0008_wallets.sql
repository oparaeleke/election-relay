alter table sponsorships add column if not exists credit_left_kobo int not null default 0;

create table if not exists sponsorship_subs (
  sponsorship_id int not null,
  user_id text not null,
  created_at timestamptz not null default now(),
  primary key (sponsorship_id, user_id)
);

create table if not exists payouts (
  id serial primary key,
  user_id text not null,
  reference text not null unique,
  amount_kobo int not null,
  bank_code text not null,
  account_number text not null,
  account_name text not null,
  status text not null default 'pending',
  created_at timestamptz not null default now()
);

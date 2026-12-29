create table if not exists user_groups (
  id serial primary key,
  name text not null,
  name_key text not null unique,
  secret_hash text not null,
  owner_id text not null,
  created_at timestamptz not null default now()
);

create table if not exists user_group_members (
  group_id int not null references user_groups(id),
  user_id text not null,
  joined_at timestamptz not null default now(),
  primary key (group_id, user_id)
);

alter table sponsorships add column if not exists group_id int;
alter table sponsorships add column if not exists group_name text not null default '';

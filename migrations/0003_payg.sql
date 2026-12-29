alter table relay_settings add column if not exists upload_multiplier int not null default 20;
alter table relay_settings add column if not exists view_multiplier int not null default 20;
alter table relay_settings add column if not exists upload_aws_480_kobo int not null default 100;
alter table relay_settings add column if not exists upload_aws_720_kobo int not null default 200;
alter table relay_settings add column if not exists view_aws_480_kobo int not null default 50;
alter table relay_settings add column if not exists view_aws_720_kobo int not null default 100;

alter table sessions add column if not exists quality text not null default '480';
alter table sessions add column if not exists billed_kobo int not null default 0;
alter table sessions add column if not exists video_id int;
alter table sessions add column if not exists lat double precision;
alter table sessions add column if not exists lng double precision;

create table if not exists videos (
  id serial primary key,
  user_id text not null,
  display_name text not null default '',
  polling_unit_id text not null,
  camera_id text not null,
  quality text not null,
  lat double precision not null,
  lng double precision not null,
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  status text not null default 'live'
);

create table if not exists clip_lists (
  id serial primary key,
  user_id text not null,
  title text not null,
  created_at timestamptz not null default now()
);

create table if not exists clip_items (
  id serial primary key,
  list_id int not null,
  video_id int not null,
  user_id text not null
);

create table if not exists collections (
  id serial primary key,
  user_id text not null,
  title text not null,
  created_at timestamptz not null default now()
);

create table if not exists collection_lists (
  collection_id int not null,
  list_id int not null,
  primary key (collection_id, list_id)
);

create index if not exists videos_pu_time_idx on videos (polling_unit_id, started_at);

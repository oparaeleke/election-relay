create table if not exists elections (
  id serial primary key,
  title text not null,
  held_on date not null,
  kind text not null,
  place text not null default '',
  place_name text not null default '',
  created_at timestamptz not null default now()
);

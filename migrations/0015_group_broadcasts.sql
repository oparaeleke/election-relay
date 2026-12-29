create table if not exists group_broadcasts (
  id serial primary key,
  group_id int not null references user_groups(id),
  author_id text not null,
  kind text not null,
  body text not null default '',
  quality text not null default '',
  seconds int not null default 0,
  budget_kobo int not null default 0,
  spent_kobo int not null default 0,
  status text not null default 'open',
  created_at timestamptz not null default now()
);

create index if not exists group_broadcasts_group_idx on group_broadcasts (group_id, id);

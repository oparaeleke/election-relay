create table if not exists group_notes (
  id serial primary key,
  group_id int not null references user_groups(id),
  user_id text not null,
  body text not null,
  created_at timestamptz not null default now()
);

create index if not exists group_notes_group_idx on group_notes (group_id, id);

alter table relay_settings add column if not exists extension_multiplier int not null default 3;

alter table videos add column if not exists retain_until timestamptz;
alter table videos add column if not exists upload_kobo int not null default 0;

update videos
set retain_until = started_at + interval '30 days'
where retain_until is null;

create table if not exists video_retentions (
  id serial primary key,
  video_id int not null references videos(id),
  user_id text not null,
  role text not null,
  days int not null,
  retain_until timestamptz not null,
  basis_kobo int not null,
  multiplier int not null,
  amount_kobo int not null,
  created_at timestamptz not null default now()
);

create index if not exists video_retentions_video_idx on video_retentions (video_id, id);

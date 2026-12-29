alter table videos add column if not exists share_token text;
alter table clip_lists add column if not exists share_token text;
alter table collections add column if not exists share_token text;

create unique index if not exists videos_share_token_idx on videos (share_token);
create unique index if not exists clip_lists_share_token_idx on clip_lists (share_token);
create unique index if not exists collections_share_token_idx on collections (share_token);

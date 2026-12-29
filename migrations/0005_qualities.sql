alter table relay_settings add column if not exists upload_aws_540_kobo int not null default 130;
alter table relay_settings add column if not exists upload_aws_1080_kobo int not null default 450;
alter table relay_settings add column if not exists view_aws_540_kobo int not null default 65;
alter table relay_settings add column if not exists view_aws_1080_kobo int not null default 230;

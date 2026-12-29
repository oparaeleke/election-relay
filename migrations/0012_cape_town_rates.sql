-- AWS cost of one minute, in millionths of a dollar. Measured for af-south-1:
-- S3 Standard about $0.027/GB held 30 days, PUTs at $0.005 per 1,000, one slice
-- every 2 seconds, and CloudFront egress to Africa at $0.11/GB. The multiplier
-- stays separate and defaults to 3, so the user pays about three times that cost.
alter table relay_settings add column if not exists upload_usd_480_micro int not null default 325;
alter table relay_settings add column if not exists upload_usd_540_micro int not null default 427;
alter table relay_settings add column if not exists upload_usd_720_micro int not null default 588;
alter table relay_settings add column if not exists upload_usd_1080_micro int not null default 1095;
alter table relay_settings add column if not exists view_usd_480_micro int not null default 578;
alter table relay_settings add column if not exists view_usd_540_micro int not null default 1089;
alter table relay_settings add column if not exists view_usd_720_micro int not null default 1650;
alter table relay_settings add column if not exists view_usd_1080_micro int not null default 3710;

update relay_settings
set upload_multiplier = 3, view_multiplier = 3
where id = 1 and upload_multiplier = 20 and view_multiplier = 20;

alter table day_cogs add column if not exists usd_micros bigint not null default 0;

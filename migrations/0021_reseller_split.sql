alter table reseller_codes add column if not exists buyer_percent int not null default 25;
alter table reseller_redemptions add column if not exists buyer_percent int not null default 25;
alter table reseller_redemptions add column if not exists owner_kobo int not null default 0;

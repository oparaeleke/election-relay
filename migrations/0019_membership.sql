alter table members add column if not exists plan text not null default '';
alter table members add column if not exists plan_zones text not null default '';
alter table members add column if not exists membership_until timestamptz;
alter table relay_settings add column if not exists hierarchy_lock boolean not null default false;

update members
set plan = 'basic', membership_until = now() + interval '2 years'
where onboarded = true and plan = '';

alter table members add column if not exists cognito_sub text not null default '';

create unique index if not exists members_cognito_sub_idx on members (cognito_sub) where cognito_sub <> '';

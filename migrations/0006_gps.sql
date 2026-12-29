create table if not exists gps_overrides (
  scope text primary key,
  gps_on boolean not null
);

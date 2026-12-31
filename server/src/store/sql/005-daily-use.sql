-- What was used on a day (in UTC), for the limits. Rows are removed after two days.
-- `person` is a code made from the GitHub account's number with a secret: it says nothing by itself, and
-- it stays the same when an account is deleted and made again. The row 'everybody' holds the time that
-- all sandboxes paid by the service ran.
create table daily_use (
  day date not null,
  person text not null,
  rounds integer not null default 0,
  seconds double precision not null default 0,
  primary key (day, person)
);

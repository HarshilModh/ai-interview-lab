-- Who entered the promo code, for more rounds a day (see limits.ts). `code` is a mark made from the code with a
-- secret, not the code itself. After the code is changed or taken away, the marks of the old one no longer count.
create table promo_uses (
  owner text primary key references "user" ("id") on delete cascade,
  code text not null,
  used_at timestamptz not null default now()
);

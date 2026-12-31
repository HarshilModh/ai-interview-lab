-- What belongs to the service and not to a round, for example the name its cloud sandboxes carry.
create table server_state (
  name text primary key,
  value text not null
);

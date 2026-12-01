-- Run after schema.sql. All appointments are fixed one-hour blocks until configurable duration is implemented.
begin;
alter table public.academy_bookings add constraint academy_no_confirmed_overlap
 exclude using gist (tsrange(preferred_start AT TIME ZONE 'UTC', (preferred_start AT TIME ZONE 'UTC') + interval '1 hour','[)') with &&)
 where (status = 'confirmed');
commit;

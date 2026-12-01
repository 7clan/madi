\set ON_ERROR_STOP on
-- Isolated CI database. Never use against production.
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create schema auth;
create table auth.users(id uuid primary key);
\ir ../academy/schema.sql
\ir ../academy/002-booking-conflicts.sql
\ir ../academy/003-security.sql
\ir ../academy/004-availability.sql
\ir ../academy/005-account-revocation.sql
insert into public.academy_slots(starts_at) values ('2027-06-01 09:30:00+00');
insert into auth.users values ('00000000-0000-4000-8000-000000000001'),('00000000-0000-4000-8000-000000000002');
insert into public.academy_bookings(student_id,format,preferred_start,status) values
('00000000-0000-4000-8000-000000000001','private','2027-06-01 09:00:00+00','confirmed'),
('00000000-0000-4000-8000-000000000002','private','2027-06-01 09:30:00+00','requested');
do $$ begin
  begin
    update public.academy_bookings set status='confirmed' where status='requested';
    raise exception 'Overlapping confirmed appointments were accepted';
  exception when exclusion_violation then
    raise notice 'PASS: overlapping confirmation denied';
  end;
end $$;
insert into public.academy_bookings(student_id,format,preferred_start,status) values
('00000000-0000-4000-8000-000000000002','private','2027-06-01 10:00:00+00','confirmed');
do $$ begin
  if (select count(*) from public.academy_bookings where status='confirmed') <> 2 then raise exception 'Adjacent booking failed';end if;
  if has_table_privilege('anon','public.academy_orders','select') or has_table_privilege('authenticated','public.academy_orders','update') then raise exception 'Unexpected direct order privileges';end if;
  raise notice 'PASS: adjacent bookings accepted; browser order privileges denied';
end $$;

do $$ begin
 if not public.academy_rate_limit(repeat('a',64),2,60) or not public.academy_rate_limit(repeat('a',64),2,60) or public.academy_rate_limit(repeat('a',64),2,60) then raise exception 'Rate limiter failed'; end if;
 if has_function_privilege('authenticated','public.academy_rate_limit(text,integer,integer)','execute') then raise exception 'Browser can invoke private limiter'; end if;
 raise notice 'PASS: rate limit and restricted RPC';
end $$;

do $$ begin
 begin
 insert into public.academy_bookings(student_id,format,preferred_start,status) values ('00000000-0000-4000-8000-000000000001','private','2027-06-02 09:00:00+00','requested');
 raise exception 'Unpublished slot accepted';
 exception when check_violation then raise notice 'PASS: unpublished slot blocked';end;
end $$;

-- Apply after 003. Explicit availability slots; all sessions one hour.
begin;
create table public.academy_slots (
 id uuid primary key default gen_random_uuid(),
 starts_at timestamptz not null unique,
 active boolean not null default true,
 created_at timestamptz not null default now()
);
alter table public.academy_slots enable row level security;
revoke all on public.academy_slots from public,anon,authenticated;
grant select,insert,update on public.academy_slots to service_role;
alter table public.academy_bookings add column contact_email text check(char_length(contact_email)<=254);
alter table public.academy_orders add column terms_version text check(char_length(terms_version)<=80);
create function public.academy_check_booking_slot() returns trigger language plpgsql security invoker set search_path=public,pg_temp as $$
begin
 if (tg_op='INSERT' and new.status='requested') or (tg_op='UPDATE' and new.status='confirmed' and old.status is distinct from new.status) then
   perform 1 from public.academy_slots where starts_at=new.preferred_start and active for share;
   if not found then raise exception 'Slot unavailable' using errcode='23514';end if;
 end if;
 return new;
end $$;
create trigger academy_booking_slot_check before insert or update on public.academy_bookings for each row execute function public.academy_check_booking_slot();
revoke all on function public.academy_check_booking_slot() from public,anon,authenticated;
grant execute on function public.academy_check_booking_slot() to service_role;
commit;

-- Run after 004. Revoke older access tokens when a password is reset.
begin;
create table public.academy_user_security (
 student_id uuid primary key references auth.users(id) on delete cascade,
 revoked_before timestamptz not null
);
alter table public.academy_user_security enable row level security;
revoke all on public.academy_user_security from public,anon,authenticated;
grant select,insert,update on public.academy_user_security to service_role;
create function public.academy_revoke_user_sessions(p_user uuid) returns void language sql security invoker set search_path=public,pg_temp as $$
 insert into public.academy_user_security(student_id,revoked_before) values(p_user,now())
 on conflict(student_id) do update set revoked_before=excluded.revoked_before;
$$;
revoke all on function public.academy_revoke_user_sessions(uuid) from public,anon,authenticated;
grant execute on function public.academy_revoke_user_sessions(uuid) to service_role;
commit;

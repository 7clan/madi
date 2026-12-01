-- Apply after 002. No browser privileges; trusted server only.
begin;
create table public.academy_rate_limits (
 bucket text primary key check(length(bucket)=64),
 hits integer not null check(hits>0),
 reset_at timestamptz not null
);
create table public.academy_audit (
 id bigint generated always as identity primary key,
 actor_id uuid not null,
 action text not null check(length(action)<=80),
 target_id uuid,
 created_at timestamptz not null default now()
);
create table public.academy_revoked_sessions (
 session_id uuid primary key,
 expires_at timestamptz not null
);
alter table public.academy_rate_limits enable row level security;
alter table public.academy_audit enable row level security;
alter table public.academy_revoked_sessions enable row level security;
revoke all on public.academy_rate_limits,public.academy_audit,public.academy_revoked_sessions from public,anon,authenticated;
grant select,insert,update,delete on public.academy_rate_limits,public.academy_revoked_sessions to service_role;
grant select,insert on public.academy_audit to service_role;
grant usage,select on sequence public.academy_audit_id_seq to service_role;
create function public.academy_rate_limit(p_bucket text,p_limit integer,p_window integer)
returns boolean language plpgsql security invoker set search_path=public,pg_temp as $$
declare n integer;
begin
 if p_bucket !~ '^[0-9a-f]{64}$' or p_limit not between 1 and 1000 or p_window not between 1 and 86400 then raise exception 'invalid rate limit'; end if;
 insert into public.academy_rate_limits as t(bucket,hits,reset_at)
 values(p_bucket,1,now()+make_interval(secs=>p_window))
 on conflict(bucket) do update set hits=case when t.reset_at<=now() then 1 else least(t.hits+1,1000000) end,
 reset_at=case when t.reset_at<=now() then excluded.reset_at else t.reset_at end
 returning hits into n;
 return n<=p_limit;
end $$;
revoke all on function public.academy_rate_limit(text,integer,integer) from public,anon,authenticated;
grant execute on function public.academy_rate_limit(text,integer,integer) to service_role;
create unique index academy_one_open_request on public.academy_bookings(student_id,preferred_start) where status in ('requested','confirmed');
commit;

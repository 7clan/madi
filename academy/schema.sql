-- Run only in a new, client-owned Supabase project after review.
begin;
create table public.academy_courses (
 id uuid primary key default gen_random_uuid(),
 slug text not null unique,
 title_en text not null,
 title_ar text not null,
 description_en text not null default '',
 description_ar text not null default '',
 price_minor integer not null check(price_minor > 0),
 currency text not null default 'SAR' check(currency = 'SAR'),
 published boolean not null default false,
 created_at timestamptz not null default now()
);
create table public.academy_lessons (
 id uuid primary key default gen_random_uuid(),
 course_id uuid not null references public.academy_courses(id) on delete restrict,
 position integer not null check(position > 0),
 title_en text not null,
 title_ar text not null,
 stream_uid text not null check(stream_uid ~ '^[a-f0-9]{32}$'),
 published boolean not null default false,
 unique(course_id,position)
);
create table public.academy_orders (
 id uuid primary key default gen_random_uuid(),
 student_id uuid not null references auth.users(id) on delete restrict,
 course_id uuid not null references public.academy_courses(id) on delete restrict,
 amount_minor integer not null check(amount_minor > 0),
 currency text not null check(currency = 'SAR'),
 invoice_id uuid unique,
 status text not null default 'pending' check(status in ('pending','paid','failed','expired','refunded','canceled')),
 created_at timestamptz not null default now()
);
create unique index academy_one_active_order on public.academy_orders(student_id,course_id)
 where status in ('pending','paid');
create table public.academy_bookings (
 id uuid primary key default gen_random_uuid(),
 student_id uuid not null references auth.users(id) on delete restrict,
 format text not null check(format in ('private','group','salon')),
 preferred_start timestamptz not null,
 notes text not null default '' check(char_length(notes)<=1000),
 status text not null default 'requested' check(status in ('requested','confirmed','declined','canceled')),
 created_at timestamptz not null default now()
);
create table public.academy_progress (
 student_id uuid not null references auth.users(id) on delete cascade,
 lesson_id uuid not null references public.academy_lessons(id) on delete cascade,
 completed_at timestamptz not null default now(),
 primary key(student_id,lesson_id)
);
-- Default-deny for browser clients; only trusted server uses service_role.
alter table public.academy_courses enable row level security;
alter table public.academy_lessons enable row level security;
alter table public.academy_orders enable row level security;
alter table public.academy_bookings enable row level security;
alter table public.academy_progress enable row level security;
revoke all on public.academy_courses, public.academy_lessons, public.academy_orders,
 public.academy_bookings, public.academy_progress from public, anon, authenticated;
grant select, insert, update, delete on public.academy_courses, public.academy_lessons,
 public.academy_orders, public.academy_bookings, public.academy_progress to service_role;
commit;

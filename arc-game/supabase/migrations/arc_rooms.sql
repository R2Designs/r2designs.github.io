-- Arc multiplayer rooms. Only the `arc` function (service role) touches these tables:
-- row level security is on with no policies, so browsers cannot read hidden hands.
create table public.arc_rooms (
  id uuid primary key default gen_random_uuid(),
  code text not null check (code ~ '^[0-9]{6}$'),
  host uuid not null references auth.users (id) on delete cascade,
  status text not null default 'lobby' check (status in ('lobby', 'playing', 'over')),
  config jsonb not null,
  state jsonb,
  version integer not null default 1,
  updated_at bigint not null
);
create unique index arc_rooms_open_code on public.arc_rooms (code) where status <> 'over';
create index arc_rooms_updated on public.arc_rooms (updated_at);
create index arc_rooms_host on public.arc_rooms (host);
create table public.arc_members (
  room_id uuid not null references public.arc_rooms (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  seat smallint not null check (seat between 0 and 3),
  name text not null,
  avatar text,
  last_seen bigint not null,
  left_at bigint,
  forfeited boolean not null default false,
  primary key (room_id, user_id),
  unique (room_id, seat) deferrable initially immediate
);
create index arc_members_user on public.arc_members (user_id);
create table public.arc_misses (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  at bigint not null
);
create index arc_misses_user on public.arc_misses (user_id, at);
alter table public.arc_rooms enable row level security;
alter table public.arc_members enable row level security;
alter table public.arc_misses enable row level security;
revoke all on public.arc_rooms, public.arc_members, public.arc_misses from anon, authenticated;
grant all on public.arc_rooms, public.arc_members, public.arc_misses to service_role;

-- Match history: one line per person per finished online game. Rooms are cleared after two days, these stay.
-- Only the `arc` function reads it. Deleting an account deletes that person's lines.
create table public.arc_results (
  game_id uuid not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  ended_at bigint not null,
  name text not null,
  points smallint not null,
  won boolean not null,
  turns smallint not null,
  ais smallint not null,
  primary key (game_id, user_id)
);
create index arc_results_user on public.arc_results (user_id, ended_at desc);
alter table public.arc_results enable row level security;
revoke all on public.arc_results from anon, authenticated;
grant all on public.arc_results to service_role;

-- Games that finished before this existed and whose rooms are still here.
insert into public.arc_results (game_id, user_id, ended_at, name, points, won, turns, ais)
select r.id, m.user_id, r.updated_at, m.name,
  (select coalesce(sum((v.value ->> 1)::int), 0) from jsonb_each(r.state -> 'vert') v where (v.value ->> 0)::int = m.seat)
    + case when (r.state ->> 'longest')::int = m.seat then 2 else 0 end
    + case when (r.state ->> 'army')::int = m.seat then 2 else 0 end
    + (r.state -> 'players' -> m.seat::int -> 'dev' ->> 1)::int + (r.state -> 'players' -> m.seat::int -> 'fresh' ->> 1)::int,
  (r.state ->> 'winner')::int = m.seat and not m.forfeited,
  (r.state ->> 'turnNo')::int,
  jsonb_array_length(r.state -> 'players') - (select count(*) from public.arc_members x where x.room_id = r.id)
from public.arc_rooms r join public.arc_members m on m.room_id = r.id
where r.status = 'over' and r.state is not null
on conflict do nothing;

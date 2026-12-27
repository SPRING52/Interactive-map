-- Service Map IDs are stable. Retain archived IDs when extending the catalogue.
create table private.catalog_ids (id integer primary key);
alter table private.catalog_ids enable row level security;
revoke all on private.catalog_ids from public, anon, authenticated;
insert into private.catalog_ids (id) select unnest(array[
  7245,7418,8616,8657,8663,8675,14432,14436,14463,14466,20402,20405,20406,20433,
  20444,20465,20878,20930,20932,20939,20996,21006,21010,21015,21036,21055,21063,21072,
  21104,21106,21119,21140,21189,21190,21204,21303,21319,21372,21378,27491,33261,33272,
  35260,39237,39238,39267,39322,39363,39368,39412,39527,39606,39667,39735,39784,39815,
  39817,39823,39846,39875,39881,39910,40020,40098,40142,40150,40157,40258,40297,40356,
  40386,40431,40559,40677,40731,40774,40798,40802,40808,40838,40921,40950,41031,41102,
  41326,41470,41601,41783,41791,41835,41907,41915,41960,41977,42088,42114,42127,42348,
  42450,42505,42611,42705,42802,42848,42856,42868,42884,42894,45569,45575,45577,45578,
  45580,46125,50549,50768,50912,50935,50957,50964,50986,50991,51342,52958,52959,52960,
  53485,53822,53823,53826,53829,53830,53831,53834,54579,54632,54700,54910,54936,57427,
  58015,59384,59397,59408,60316,68426,72348,73362,73691,74353,74731,74732,75086,75262,
  75793,76063,76078,76225,77503,77628,77686,77687,77688,77689,77692,77921,79303,80403,
  80431
]);

create table public.place_marks (
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  place_id integer not null references private.catalog_ids(id),
  visited boolean not null default false,
  visited_at timestamptz,
  favorite boolean not null default false,
  wanted boolean not null default false,
  revision bigint not null default 1,
  primary key(user_id, place_id),
  check (visited = (visited_at is not null))
);
create index place_marks_place_idx on public.place_marks(place_id);
alter table public.place_marks enable row level security;
revoke all on public.place_marks from public, anon, authenticated;
grant select, insert(place_id,visited,favorite,wanted), update(visited,favorite,wanted)
  on public.place_marks to authenticated;

create policy team_read_marks on public.place_marks for select to authenticated
  using ((select private.is_member()));
create policy add_own_marks on public.place_marks for insert to authenticated
  with check ((select private.is_member()) and user_id=(select auth.uid()));
create policy edit_own_marks on public.place_marks for update to authenticated
  using ((select private.is_member()) and user_id=(select auth.uid()))
  with check ((select private.is_member()) and user_id=(select auth.uid()));

-- Undo is an UPDATE. Subscribers receive it with the same RLS checks as a visit.
create function private.stamp_place_mark() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    new.revision := old.revision + 1;
  end if;
  if not new.visited then
    new.visited_at := null;
  elsif tg_op = 'INSERT' or not old.visited then
    new.visited_at := now();
  end if;
  return new;
end $$;
revoke all on function private.stamp_place_mark() from public, anon, authenticated;
create trigger stamp_place_mark before insert or update on public.place_marks
  for each row execute function private.stamp_place_mark();
alter publication supabase_realtime add table public.place_marks;

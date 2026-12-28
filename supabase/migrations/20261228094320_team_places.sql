-- Extend the public catalogue without replacing any existing IDs or visits.
insert into private.catalog_ids(id) select unnest(array[
  20458,20459,20476,20609,20736,20891,20984,32358,32359,32360,
  39291,39674,39795,53583,53584,53586,53969,71426,71427,71639,
  71642,71678,71681,71682,71683,77690,80988
]);

-- Negative IDs are reserved for the team's places. Positive IDs belong to Service Map.
create table public.team_places (
  id integer generated always as identity (increment by -1 start with -1 maxvalue -1) primary key,
  owner uuid not null default auth.uid() references public.profiles(id),
  request_id uuid not null,
  name text not null check (length(btrim(name)) between 1 and 90),
  description text not null default '' check (length(description) <= 500),
  lon double precision not null check (lon between 24.49 and 25.26),
  lat double precision not null check (lat between 59.895 and 60.405),
  kind text not null check (kind in ('park','beach','sight','fun','food','view','shop','abandoned','secret','photo','custom')),
  category text not null default '',
  symbol text not null default '',
  archived boolean not null default false,
  revision bigint not null default 1,
  unique(owner,request_id),
  check (case when kind='custom' then length(btrim(category)) between 1 and 32 and symbol in ('star','heart','bike','coffee','camera','trees')
              else category='' and symbol='' end)
);
alter table public.team_places enable row level security;
revoke all on public.team_places from public, anon, authenticated;
grant select, insert(request_id,name,description,lon,lat,kind,category,symbol),
  update(name,description,lon,lat,kind,category,symbol,archived)
  on public.team_places to authenticated;

create policy team_read_places on public.team_places for select to authenticated
  using ((select private.is_member()));
create policy add_own_place on public.team_places for insert to authenticated
  with check ((select private.is_member()) and owner=(select auth.uid()));
create policy change_own_place on public.team_places for update to authenticated
  using ((select private.is_member()) and owner=(select auth.uid()))
  with check ((select private.is_member()) and owner=(select auth.uid()));

-- Only the trigger can register the generated ID for the place_marks FK.
create function private.register_team_place() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.id >= 0 or new.owner is distinct from auth.uid() or not private.is_member() then
    raise exception 'Invalid place owner';
  end if;
  insert into private.catalog_ids(id) values(new.id);
  return new;
end $$;
revoke all on function private.register_team_place() from public, anon, authenticated;
create trigger register_team_place after insert on public.team_places
  for each row execute function private.register_team_place();

create function private.advance_place_revision() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  new.revision := old.revision + 1;
  return new;
end $$;
revoke all on function private.advance_place_revision() from public, anon, authenticated;
create trigger advance_place_revision before update on public.team_places
  for each row execute function private.advance_place_revision();
alter publication supabase_realtime add table public.team_places;

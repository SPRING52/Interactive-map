-- The team has one shared timeline. A future end is the automatic deadline.
-- No scheduler, client heartbeat or location data is required.
lock table public.place_marks in share row exclusive mode;
create table private.walks (
  id uuid primary key,
  started_at timestamptz not null,
  ended_at timestamptz not null,
  title text not null default '' check (length(title) <= 80),
  note text not null default '' check (length(note) <= 3000),
  revision integer not null default 1,
  check (isfinite(started_at) and isfinite(ended_at) and ended_at > started_at
         and ended_at <= started_at + interval '12 hours'),
  exclude using gist (tstzrange(started_at,ended_at,'[)') with &&)
);
create index walks_ended_idx on private.walks(ended_at);
create table private.visit_events (
  id bigint generated always as identity primary key,
  author uuid not null references public.profiles(id) on delete cascade,
  place integer not null references private.catalog_ids(id),
  walk uuid references private.walks(id),
  occurred timestamptz not null,
  repeated boolean not null default false,
  cancelled boolean not null default false,
  request_id uuid,
  recipient uuid references public.profiles(id) on delete set null,
  seen boolean not null default false,
  confirmed boolean not null default false,
  reply_to bigint references private.visit_events(id) on delete set null,
  unique(author,request_id)
);
create index visit_events_author_place on private.visit_events(author,place,id desc) where not cancelled;
create index visit_events_walk on private.visit_events(walk);
create index visit_events_place on private.visit_events(place);
create index visit_events_recipient on private.visit_events(recipient,id desc);
create index visit_events_reply on private.visit_events(reply_to);
alter table private.walks enable row level security;
alter table private.visit_events enable row level security;
revoke all on private.walks,private.visit_events from public,anon,authenticated;
create policy walks_internal on private.walks for all using (false) with check (false);
create policy events_internal on private.visit_events for all using (false) with check (false);

-- Import only the facts already recorded. No generated invitations or walks.
insert into private.visit_events(author,place,occurred)
  select user_id,place_id,visited_at from public.place_marks where visited;

-- Only an invalidation counter goes over Realtime, never the recipient's inbox.
create table public.walk_updates (
  id integer primary key check (id=1),
  revision bigint not null default 0
);
insert into public.walk_updates(id) values(1);
alter table public.walk_updates enable row level security;
revoke all on public.walk_updates from public,anon,authenticated;
grant select on public.walk_updates to authenticated;
create policy team_walk_updates on public.walk_updates for select to authenticated
  using ((select private.is_member()));
alter publication supabase_realtime add table public.walk_updates;

-- Serialize map edits and walk commands in the same order, before locking mark rows.
create function private.lock_walks() returns trigger language plpgsql security invoker
set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(284012);
  return null;
end $$;
revoke all on function private.lock_walks() from public,anon,authenticated;
create trigger lock_walks before insert or update on public.place_marks
  for each statement execute function private.lock_walks();

-- Keep the existing map API. A first visit is logged after the row passed RLS.
create function private.log_first_visit() returns trigger language plpgsql security definer
set search_path = '' as $$
declare at_time timestamptz := clock_timestamp();
begin
  if not new.visited or (tg_op='UPDATE' and old.visited) then return null; end if;
  if new.user_id is distinct from auth.uid() or not private.is_member() then raise exception 'denied'; end if;
  -- When accepting an invitation the command has already inserted its dated event.
  if exists(select from private.visit_events where author=new.user_id and place=new.place_id and not cancelled)
    then return null; end if;
  insert into private.visit_events(author,place,walk,occurred,recipient)
  values(new.user_id,new.place_id,(select id from private.walks where ended_at>at_time),at_time,
    (select user_id from private.invites where user_id<>new.user_id));
  update public.walk_updates set revision=revision+1 where id=1;
  return null;
end $$;
revoke all on function private.log_first_visit() from public,anon,authenticated;
create trigger log_first_visit after insert or update on public.place_marks
  for each row execute function private.log_first_visit();

-- Runs after stamp_place_mark. Undo only the most recently recorded event.
create function private.undo_visit() returns trigger language plpgsql security definer
set search_path = '' as $$
declare last_id bigint;
begin
  if old.user_id is distinct from auth.uid() or not private.is_member() then raise exception 'denied'; end if;
  select id into last_id from private.visit_events
    where author=old.user_id and place=old.place_id and not cancelled order by id desc limit 1;
  update private.visit_events set cancelled=true,seen=true where id=last_id;
  update private.visit_events set confirmed=false where id=
    (select reply_to from private.visit_events where id=last_id);
  select occurred into new.visited_at from private.visit_events
    where author=old.user_id and place=old.place_id and not cancelled order by id limit 1;
  new.visited := new.visited_at is not null;
  update public.walk_updates set revision=revision+1 where id=1;
  return new;
end $$;
revoke all on function private.undo_visit() from public,anon,authenticated;
create trigger undo_visit before update on public.place_marks
  for each row when (old.visited and not new.visited) execute function private.undo_visit();

-- One guarded entry point. Derive identity, recipients and visit times on the server.
create function private.walk_api(cmd jsonb) returns jsonb language plpgsql security definer
set search_path = '' as $$
declare
  actor uuid := auth.uid();
  op text := cmd->>'op';
  moment timestamptz;
  active_id uuid;
  target uuid;
  point integer;
  source private.visit_events%rowtype;
  prior boolean;
  start_time timestamptz;
  end_time timestamptz;
begin
  if actor is null or not private.is_member() then raise exception 'denied' using errcode='42501'; end if;
  if op='read' then
    return jsonb_build_object(
      'now',clock_timestamp(),
      'walks',coalesce((select jsonb_agg(w order by started_at desc) from private.walks w),'[]'),
      'repeats',coalesce((select jsonb_agg(r) from (
        select place, author=actor as mine, (occurred at time zone 'Europe/Helsinki')::date as day, count(*) as total
        from private.visit_events where repeated and not cancelled group by 1,2,3) r),'[]'),
      'inbox',coalesce((select jsonb_agg(n order by n.id desc) from (
        select id,place,occurred,seen,confirmed,cancelled,walk from private.visit_events
        where recipient=actor) n),'[]')
    );
  end if;
  perform pg_advisory_xact_lock(284012);
  moment := clock_timestamp();
  select id into active_id from private.walks where ended_at>moment;
  if op in ('start','finish','edit','repeat') then
    target := (cmd->>'id')::uuid;
    if target is null then raise exception 'missing_id'; end if;
  end if;
  if op='start' then
    if exists(select from private.walks where id=target) then return 'true'; end if;
    if active_id is not null then raise exception 'conflict'; end if;
    insert into private.walks(id,started_at,ended_at) values(target,moment,moment+interval '12 hours');
  elsif op='finish' then
    update private.walks set ended_at=moment,revision=revision+1 where id=target and ended_at>moment;
    if not found then raise exception 'conflict'; end if;
  elsif op='edit' then
    start_time := (cmd->>'start')::timestamptz;
    end_time := (cmd->>'end')::timestamptz;
    if end_time>moment then raise exception 'invalid_time'; end if;
    update private.walks set title=btrim(cmd->>'title'),note=cmd->>'note',started_at=start_time,
      ended_at=end_time,revision=revision+1 where id=target and ended_at<=moment
      and revision=(cmd->>'revision')::integer;
    if not found then raise exception 'conflict'; end if;
  elsif op='seen' then
    update private.visit_events set seen=true where recipient=actor and not seen and id<=(cmd->>'through')::bigint;
    if not found then return 'true'; end if;
  elsif op='repeat' then
    point := (cmd->>'place')::integer;
    if exists(select from private.visit_events where author=actor and request_id=target) then return 'true'; end if;
    if active_id is distinct from (cmd->>'walk')::uuid then raise exception 'conflict'; end if;
    update public.place_marks set visited=true where user_id=actor and place_id=point and visited;
    if not found then raise exception 'not_visited'; end if;
    insert into private.visit_events(author,place,walk,occurred,repeated,request_id,recipient)
    values(actor,point,active_id,moment,true,target,
      case when active_id is not null then (select user_id from private.invites where user_id<>actor) end);
  elsif op='confirm' then
    select * into source from private.visit_events where recipient=actor and id=(cmd->>'event')::bigint and not cancelled;
    if not found then raise exception 'conflict'; end if;
    if source.confirmed then return 'true'; end if;
    select exists(select from public.place_marks where user_id=actor and place_id=source.place and visited) into prior;
    insert into private.visit_events(author,place,walk,occurred,repeated,reply_to)
      values(actor,source.place,source.walk,source.occurred,prior,source.id);
    insert into public.place_marks(user_id,place_id,visited) values(actor,source.place,true)
      on conflict(user_id,place_id) do update set visited=true;
    update private.visit_events set confirmed=true,seen=true where id=source.id;
  else
    raise exception 'unknown_operation';
  end if;
  update public.walk_updates set revision=revision+1 where id=1;
  return 'true';
end $$;
revoke all on function private.walk_api(jsonb) from public,anon,authenticated;
grant execute on function private.walk_api(jsonb) to authenticated;
create function public.walk_api(cmd jsonb) returns jsonb language sql security invoker
set search_path = '' as $$ select private.walk_api(cmd) $$;
revoke all on function public.walk_api(jsonb) from public,anon,authenticated;
grant execute on function public.walk_api(jsonb) to authenticated;

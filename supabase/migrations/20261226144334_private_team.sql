-- Dedicated Supabase project for one two-person team. Run before enabling Google sign-in.
begin;
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to authenticated;

create table private.invites (
  slot smallint primary key check (slot in (1,2)),
  email text unique not null check (email = lower(trim(email)) and email like '%@%'),
  user_id uuid unique references auth.users(id) on delete set null
);
revoke all on private.invites from public, anon, authenticated;
alter table private.invites enable row level security;

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  nickname text not null check (length(trim(nickname)) between 1 and 32),
  color text not null check (color ~ '^#[0-9a-fA-F]{6}$'),
  avatar text not null check (avatar in ('compass','mountain','star','bike','trees','ship'))
);
alter table public.profiles enable row level security;
revoke all on public.profiles from public, anon, authenticated;
grant select, update(nickname,color,avatar) on public.profiles to authenticated;

-- Uninvited signups roll back with the auth.users transaction. App metadata
-- is issued by Auth, unlike the editable user_metadata fields.
create function private.accept_invite() returns trigger
language plpgsql security definer set search_path = '' as $$
declare member_slot smallint;
begin
  if new.raw_app_meta_data->>'provider' is distinct from 'google' then
    raise exception 'Invitation required' using errcode='42501';
  end if;
  update private.invites set user_id=new.id
    where email=lower(new.email) and user_id is null returning slot into member_slot;
  if member_slot is null then
    raise exception 'Invitation required' using errcode='42501';
  end if;
  insert into public.profiles(id,nickname,color,avatar)
    values(new.id,'#' || member_slot,case member_slot when 1 then '#3478ec' else '#149c78' end,
      case member_slot when 1 then 'compass' else 'mountain' end);
  return new;
end $$;
revoke all on function private.accept_invite() from public,anon,authenticated;
create trigger accept_invite after insert on auth.users
  for each row execute function private.accept_invite();

create function private.is_member() returns boolean language sql stable security definer
set search_path = '' as $$
  select exists (
    select 1 from private.invites i join auth.users u on u.id=i.user_id
    where u.id=auth.uid() and i.email=lower(u.email) and u.email_confirmed_at is not null
      and u.raw_app_meta_data->>'provider'='google'
      and exists(select 1 from auth.identities a where a.user_id=u.id and a.provider='google'
        and lower(a.identity_data->>'email')=i.email and a.identity_data->>'email_verified'='true')
  )
$$;
revoke all on function private.is_member() from public, anon;
grant execute on function private.is_member() to authenticated;
create policy team_profiles on public.profiles for select to authenticated
  using ((select private.is_member()));
create policy own_profile on public.profiles for update to authenticated
  using ((select private.is_member()) and id=(select auth.uid()))
  with check ((select private.is_member()) and id=(select auth.uid()));

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('team-photos','team-photos',false,5242880,array['image/jpeg','image/webp','image/png']);
create policy team_images on storage.objects for select to authenticated
  using (bucket_id='team-photos' and (select private.is_member()));
create policy upload_own_image on storage.objects for insert to authenticated
  with check (bucket_id='team-photos' and (select private.is_member())
    and (storage.foldername(name))[1]=(select auth.uid())::text);
create policy remove_own_image on storage.objects for delete to authenticated
  using (bucket_id='team-photos' and (select private.is_member())
    and (storage.foldername(name))[1]=(select auth.uid())::text);
alter publication supabase_realtime add table public.profiles;
commit;

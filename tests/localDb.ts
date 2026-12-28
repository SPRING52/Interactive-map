import type { PGlite } from '@electric-sql/pglite'
import { readFileSync } from 'node:fs'

export async function setupMap(db: PGlite) {
  // Model only the Supabase primitives referenced by the migration.
  await db.exec(`
 create role anon;create role authenticated;
 create schema auth;create schema storage;
 grant usage on schema auth,storage to anon,authenticated;
 create table auth.users(id uuid primary key,email text,raw_app_meta_data jsonb,email_confirmed_at timestamptz);
 create table auth.identities(user_id uuid,provider text,identity_data jsonb);
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
 create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
 create table storage.objects(bucket_id text,name text);
 create function storage.foldername(text) returns text[] language sql immutable as $$select string_to_array($1,'/')$$;
 alter table storage.objects enable row level security;
 grant select,insert,delete on storage.objects to anon,authenticated;
 create publication supabase_realtime;
 insert into auth.users values('11111111-1111-4111-8111-111111111113','other@example.test','{"provider":"google"}',now());
 `)
  await db.exec(readFileSync('supabase/migrations/20261226144334_private_team.sql', 'utf8'))
  await db.exec(readFileSync('supabase/migrations/20261227124520_place_marks.sql', 'utf8'))
  await db.exec(readFileSync('supabase/migrations/20261228094320_team_places.sql', 'utf8'))
}
export const applyWalks = (db: PGlite) =>
  db.exec(readFileSync('supabase/migrations/20261228193717_team_walks.sql', 'utf8'))

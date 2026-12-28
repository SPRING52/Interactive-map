import { it, expect } from 'vitest'
import { PGlite } from '@electric-sql/pglite'
import { readFileSync } from 'node:fs'

it('runs the team migration and exercises grants, invitations, revocation and row policies', async () => {
  const db = new PGlite()
  const id = (n: number) => '11111111-1111-4111-8111-11111111111' + n
  const login = async (n: number) =>
    db.exec(
      n
        ? "reset role; set role authenticated; set request.jwt.claim.sub='" + id(n) + "'"
        : 'reset role;set role anon',
    )
  const add = (n: number, email: string, provider = 'google') =>
    db.query("insert into auth.users values($1,$2,jsonb_build_object('provider',$3::text),now())", [
      id(n),
      email,
      provider,
    ])
  try {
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
 insert into auth.users values('${id(3)}','other@example.test','{"provider":"google"}',now());
 `)
    await db.exec(readFileSync('supabase/migrations/20261226144334_private_team.sql', 'utf8'))
    await db.exec(readFileSync('supabase/migrations/20261227124520_place_marks.sql', 'utf8'))
    await db.exec(readFileSync('supabase/migrations/20261228094320_team_places.sql', 'utf8'))
    const ids = JSON.parse(readFileSync('public/data/places.json', 'utf8')).map(
      (p: { id: number }) => p.id,
    )
    expect((await db.query('select id from private.catalog_ids order by id')).rows).toEqual(
      ids.sort((a: number, b: number) => a - b).map((id: number) => ({ id })),
    )
    await db.exec(
      "insert into private.invites(slot,email) values(1,'first@example.test'),(2,'temporary@example.test')",
    )
    await expect(add(4, 'other@example.test')).rejects.toThrow('Invitation required')
    await expect(add(1, 'first@example.test', 'email')).rejects.toThrow('Invitation required')
    await add(1, 'First@example.test')
    await db.exec(`
      insert into auth.identities select id,'google',jsonb_build_object('email',email,'email_verified',true) from auth.users;
      delete from private.invites where slot=2 and user_id is null;
    `)
    const profiles = () => db.query('select nickname from public.profiles')
    await login(1)
    expect((await profiles()).rows).toEqual([{ nickname: '#1' }])
    await db.exec('reset role')
    await expect(add(4, 'temporary@example.test')).rejects.toThrow('Invitation required')
    await expect(add(2, 'second@example.test')).rejects.toThrow('Invitation required')
    await db.exec(
      "insert into private.invites(slot,email) values(2,lower(trim(' Second@example.test ')))",
    )
    await add(2, 'second@example.test')
    await expect(add(4, 'first@example.test')).rejects.toThrow('Invitation required')
    await db.exec(
      "insert into auth.identities select id,'google',jsonb_build_object('email',email,'email_verified',true) from auth.users where email='second@example.test'",
    )
    expect((await db.query('select slot,user_id from private.invites order by slot')).rows).toEqual([
      { slot: 1, user_id: id(1) },
      { slot: 2, user_id: id(2) },
    ])
    expect((await db.query('select public from storage.buckets')).rows).toEqual([{ public: false }])
    const images = () => db.query('select * from storage.objects')
    const upload = (n: number) =>
      db.query("insert into storage.objects values('team-photos',$1)", [id(n) + '/test.jpg'])
    const mark = () => db.query('insert into public.place_marks(place_id,visited) values(51342,true)')
    const readMarks = () =>
      db.query<{
        user_id: string
        visited: boolean
        visited_at: Date | null
        favorite: boolean
        wanted: boolean
      }>('select user_id,visited,visited_at,favorite,wanted from public.place_marks order by user_id')
    await login(0)
    await expect(mark()).rejects.toThrow()
    await expect(readMarks()).rejects.toThrow()
    await expect(profiles()).rejects.toThrow(/permission denied/)
    await expect(upload(1)).rejects.toThrow()
    for (const n of [1, 2]) {
      await login(n)
      await mark()
      await expect(mark()).rejects.toThrow()
      await expect(db.query('insert into public.place_marks (place_id) values (-1)')).rejects.toThrow()
      await expect(
        db.query('insert into public.place_marks(user_id,place_id) values ($1,7245)', [id(3 - n)]),
      ).rejects.toThrow()
      await expect(db.query('update public.place_marks set visited_at=now()')).rejects.toThrow()
      await expect(db.query('delete from public.place_marks')).rejects.toThrow()
      expect(
        (await db.query('update public.place_marks set visited=false where user_id=$1', [id(3 - n)]))
          .affectedRows,
      ).toBe(0)
      expect((await profiles()).rows).toHaveLength(2)
      await expect(db.query('select * from private.invites')).rejects.toThrow(/permission denied/)
      expect(
        (await db.query("update public.profiles set nickname='Friend' where id=$1", [id(3 - n)]))
          .affectedRows,
      ).toBe(0)
      expect(
        (await db.query("update public.profiles set nickname='Explorer' where id=$1", [id(n)]))
          .affectedRows,
      ).toBe(1)
      await expect(db.query("update public.profiles set color='not a color'")).rejects.toThrow()
      await expect(db.query('update public.profiles set id=$1', [id(3)])).rejects.toThrow()
      await upload(n)
      await expect(upload(3 - n)).rejects.toThrow()
    }
    expect((await images()).rows).toHaveLength(2)
    const both = (await readMarks()).rows
    expect(both).toHaveLength(2)
    expect(both.every((r) => r.visited && r.visited_at)).toBe(true)
    expect(
      (await db.query('update public.place_marks set wanted=true,favorite=true where revision=1'))
        .affectedRows,
    ).toBe(1)
    expect((await readMarks()).rows[1]).toEqual({ ...both[1], favorite: true, wanted: true })
    expect(
      (await db.query('update public.place_marks set visited=false where revision=1')).affectedRows,
    ).toBe(0)
    expect(
      (await db.query('update public.place_marks set visited=false where revision=2')).affectedRows,
    ).toBe(1)
    await login(1)
    expect((await readMarks()).rows).toEqual([
      both[0],
      { user_id: id(2), visited: false, visited_at: null, favorite: true, wanted: true },
    ])
    expect((await db.query('delete from storage.objects')).affectedRows).toBe(1)
    const insertPlace = () =>
      db.query<{ id: number }>(
        "insert into public.team_places(request_id,name,lon,lat,kind) values ($1,'Test',24.711,60.215,'view') returning id",
        [id(7)],
      )
    const readPlaces = () => db.query('select owner,archived,revision from public.team_places')
    const archive = () => db.query('update public.team_places set archived=true where revision=1')
    const placeId = (await insertPlace()).rows[0].id
    expect(placeId).toBeLessThan(0)
    await expect(insertPlace()).rejects.toThrow()
    await expect(db.query('update public.team_places set owner=$1', [id(2)])).rejects.toThrow()
    await expect(db.query("update public.team_places set kind='custom'")).rejects.toThrow()
    await expect(db.query('update public.team_places set lat=0')).rejects.toThrow()
    await expect(db.query('delete from public.team_places')).rejects.toThrow()
    await login(2)
    expect((await readPlaces()).rows).toHaveLength(1)
    expect((await archive()).affectedRows).toBe(0)
    await db.query('insert into public.place_marks(place_id,visited) values($1,true)', [placeId])
    await login(1)
    expect((await archive()).affectedRows).toBe(1)
    expect((await archive()).affectedRows).toBe(0)
    expect(
      (await db.query('update public.team_places set archived=false where revision=2')).affectedRows,
    ).toBe(1)
    expect(
      (await db.query('select visited from public.place_marks where place_id=$1', [placeId])).rows,
    ).toEqual([{ visited: true }])
    await login(0)
    await expect(readPlaces()).rejects.toThrow()
    await login(3)
    expect((await readPlaces()).rows).toEqual([])
    await expect(insertPlace()).rejects.toThrow()
    expect((await readMarks()).rows).toEqual([])
    await expect(mark()).rejects.toThrow()
    expect((await profiles()).rows).toHaveLength(0)
    expect((await images()).rows).toHaveLength(0)
    await expect(upload(3)).rejects.toThrow()
    await db.exec('reset role;delete from private.invites where slot=1')
    await login(1)
    expect((await readMarks()).rows).toEqual([])
    expect((await db.query('update public.place_marks set visited=false')).affectedRows).toBe(0)
    expect((await profiles()).rows).toHaveLength(0)
    expect((await images()).rows).toHaveLength(0)
  } finally {
    await db.close()
  }
}, 30000)

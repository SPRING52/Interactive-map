import { it, expect } from 'vitest'
import { PGlite } from '@electric-sql/pglite'
import { setupMap, applyWalks } from './localDb'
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
    await setupMap(db)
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
    await db.exec('reset role')
    const saved = await readMarks()
    await applyWalks(db)
    expect(await readMarks().then((r) => r.rows)).toEqual(saved.rows)
    const call = async (op: string, fields: Record<string, unknown> = {}) =>
      (
        await db.query<{ value: import('../src/walks').WalkSnapshot }>(
          'select public.walk_api($1::jsonb) as value',
          [JSON.stringify({ op, ...fields })],
        )
      ).rows[0].value
    const read = () => call('read')
    const start = { id: id(5) }
    await login(1)
    expect(await read()).toMatchObject({ walks: [], inbox: [], repeats: [] })
    await expect(db.query('select * from private.visit_events')).rejects.toThrow()
    await expect(db.query('update public.walk_updates set revision=0')).rejects.toThrow()
    await call('repeat', { id: id(6), place: 51342 })
    await call('repeat', { id: id(6), place: 51342 })
    await login(2)
    expect((await read()).inbox).toEqual([])
    await expect(call('repeat', { id: id(7), place: 51342 })).rejects.toThrow(/not_visited/)
    await call('start', start)
    await call('start', start)
    await login(1)
    await expect(call('start', { id: id(8) })).rejects.toThrow(/conflict/)
    const current = (await read()).walks[0]
    expect(Date.parse(current.ended_at) - Date.parse(current.started_at)).toBe(43200000)
    for (const n of [7, 8]) await call('repeat', { id: id(n), place: 51342, walk: start.id })
    expect((await read()).repeats[0].total).toBe(3)
    await db.exec('update public.place_marks set visited=false where place_id=51342')
    expect((await readMarks()).rows[0].visited).toBe(true)
    expect((await read()).repeats[0].total).toBe(2)
    await call('finish', start)
    await expect(call('finish', start)).rejects.toThrow(/conflict/)
    const edit = {
      ...start,
      title: 'Nuuksio',
      note: 'Lake',
      revision: 2,
      start: new Date(Date.now() - 7200000).toISOString(),
      end: new Date(Date.now() - 3600000).toISOString(),
    }
    await call('edit', edit)
    await expect(call('edit', edit)).rejects.toThrow(/conflict/)
    await expect(call('edit', { ...edit, revision: 3, end: '2100-01-01' })).rejects.toThrow()
    await login(2)
    const inbox = (await read()).inbox
    expect(inbox).toHaveLength(2)
    expect(inbox[0].cancelled).toBe(true)
    await expect(call('confirm', { event: inbox[0].id })).rejects.toThrow()
    const event = inbox[1].id
    await call('seen', { through: event })
    expect((await read()).inbox[1]).toMatchObject({ seen: true, confirmed: false })
    await login(1)
    await expect(call('confirm', { event })).rejects.toThrow()
    await login(2)
    await call('start', { id: id(9) })
    await call('confirm', { event })
    await call('confirm', { event })
    expect((await readMarks()).rows.find((r) => r.user_id === id(2))?.visited).toBe(true)
    await login(1)
    expect((await read()).inbox).toEqual([])
    await db.exec('reset role')
    expect(
      (await db.query('select walk from private.visit_events where reply_to=$1', [event])).rows,
    ).toEqual([{ walk: start.id }])
    await db.exec(
      "update private.walks set started_at=now()-interval '36 hours',ended_at=now()-interval '24 hours' where revision=1",
    )
    await login(1)
    await call('start', { id: id(4) })
    expect((await read()).walks).toHaveLength(3)
    await call('finish', { id: id(4) })
    await db.exec('insert into public.place_marks(place_id,visited) values(7245,true)')
    await login(2)
    expect((await read()).inbox[0]).toMatchObject({ place: 7245, walk: null, confirmed: false })
    await login(0)
    await expect(read()).rejects.toThrow()
    await expect(readPlaces()).rejects.toThrow()
    await login(3)
    expect((await readPlaces()).rows).toEqual([])
    await expect(read()).rejects.toThrow()
    await expect(call('start', start)).rejects.toThrow()
    await expect(insertPlace()).rejects.toThrow()
    expect((await readMarks()).rows).toEqual([])
    await expect(mark()).rejects.toThrow()
    expect((await profiles()).rows).toHaveLength(0)
    expect((await images()).rows).toHaveLength(0)
    await expect(upload(3)).rejects.toThrow()
    await db.exec('reset role;delete from private.invites where slot=1')
    await login(1)
    await expect(read()).rejects.toThrow()
    expect((await readMarks()).rows).toEqual([])
    expect((await db.query('update public.place_marks set visited=false')).affectedRows).toBe(0)
    expect((await profiles()).rows).toHaveLength(0)
    expect((await images()).rows).toHaveLength(0)
  } finally {
    await db.close()
  }
}, 30000)

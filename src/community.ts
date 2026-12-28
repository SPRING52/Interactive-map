import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { locate, type Areas, type Data, type XY, type Place, type Kind } from './model'
import { useTeam } from './team'

export type Entry = {
  name: string
  description: string
  lon: number
  lat: number
  kind: Kind
  category: string
  symbol: string
}
export type TeamPlace = Entry & {
  id: number
  owner: string
  revision: number
  archived: boolean
  request_id: string
}
export type Picking = { origin?: XY; point?: XY; error?: boolean }

export function asPlace(row: TeamPlace, areas: Areas): Place | undefined {
  const xy: XY = [row.lon, row.lat]
  const area = locate(areas, xy)
  if (!area) return
  return {
    id: row.id,
    owner: row.owner,
    name: row.name,
    description: row.description,
    kind: row.kind,
    category: row.category,
    symbol: row.symbol,
    revision: row.revision,
    area: area.id,
    city: area.city,
    xy,
    sv: '',
    address: '',
  }
}

export function useCommunity(base: Data) {
  const team = useTeam(),
    db = team?.db
  const [rows, setRows] = useState<TeamPlace[]>([])
  const [error, setError] = useState(false)
  const [ready, setReady] = useState(false)
  const request = useRef<AbortController | null>(null)
  const data = useMemo(() => {
    const places = rows
      .filter((r) => !r.archived)
      .map((r) => asPlace(r, base.areas))
      .filter((p): p is Place => !!p)
    return { ...base, places: [...base.places, ...places] }
  }, [base, rows])
  const load = useCallback(async () => {
    if (!db) return
    request.current?.abort()
    const c = new AbortController()
    request.current = c
    const list: TeamPlace[] = []
    for (let start = 0; ; start += 500) {
      const response = await db
        .from('team_places')
        .select('*')
        .order('id')
        .range(start, start + 499)
        .abortSignal(AbortSignal.any([c.signal, AbortSignal.timeout(15000)]))
      if (c.signal.aborted) return
      if (response.error) {
        setError(true)
        return
      }
      list.push(...response.data)
      if (response.data.length < 500) break
    }
    setRows((old) =>
      old.length === list.length &&
      old.every((r, i) => r.id === list[i].id && r.revision === list[i].revision)
        ? old
        : list,
    )
    setReady(true)
    setError(false)
  }, [db])
  useEffect(() => {
    if (!db) return
    void load()
    const ch = db.channel('team-places')
    for (const event of ['INSERT', 'UPDATE'] as const)
      ch.on('postgres_changes', { schema: 'public', table: 'team_places', event }, load)
    ch.subscribe((status) => {
      if (status === 'SUBSCRIBED') void load()
    })
    const refresh = () => {
      if (!document.hidden) void load()
    }
    const timer = setInterval(refresh, 60000)
    window.addEventListener('focus', refresh)
    window.addEventListener('online', refresh)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      request.current?.abort()
      clearInterval(timer)
      window.removeEventListener('focus', refresh)
      window.removeEventListener('online', refresh)
      document.removeEventListener('visibilitychange', refresh)
      void db.removeChannel(ch)
    }
  }, [db, load])

  async function save(change: Entry | { archived: boolean }, row?: TeamPlace, token?: string) {
    if (!db || !team || (row && row.owner !== team.me.id)) return
    const q = row
      ? db
          .from('team_places')
          .update(change)
          .eq('id', row.id)
          .eq('owner', team.me.id)
          .eq('revision', row.revision)
      : db.from('team_places').insert({ ...change, request_id: token })
    const result = await q.select('*').abortSignal(AbortSignal.timeout(15000)).single()
    let saved: TeamPlace | null = result.data
    // A lost response must not create another copy on retry.
    if (!row && result.error?.code === '23505' && token) {
      const retry = await db
        .from('team_places')
        .select('*')
        .eq('owner', team.me.id)
        .eq('request_id', token)
        .abortSignal(AbortSignal.timeout(15000))
        .single()
      if (retry.data && Object.entries(change).every(([k, v]) => retry.data[k] === v)) saved = retry.data
    }
    if (saved) {
      request.current?.abort()
      const current = saved
      setRows((prev) => [current, ...prev.filter((p) => p.id !== current.id)])
    }
    void load()
    return saved
  }
  return { data, rows, ready, error, load, save, me: team?.me.id }
}

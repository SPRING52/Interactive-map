import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Place } from './model'
import { summarize, type Flag, type Mark } from './marks'
import { useTeam } from './team'

const columns = 'user_id,place_id,visited,favorite,wanted,revision'
type Change = { id: number; field: Flag; value: boolean; undoRevision?: number }

export function useMarks(places: Place[]) {
  const team = useTeam()
  const db = team?.db,
    me = team?.me
  const friend = team?.profiles.find((p) => p.id !== me?.id)
  const [rows, setRows] = useState<Mark[]>()
  const [loadError, setLoadError] = useState(false)
  const [pending, setPending] = useState<Change>()
  const [failed, setFailed] = useState<Change>()
  const request = useRef<AbortController | null>(null)
  const saving = useRef<AbortController | null>(null)
  const summary = useMemo(
    () => (me && rows ? summarize(places, rows, me, friend) : undefined),
    [places, rows, me, friend],
  )

  const load = useCallback(async () => {
    if (!db) return
    request.current?.abort()
    const controller = new AbortController()
    request.current = controller
    const data: Mark[] = []
    for (let start = 0; ; start += 500) {
      const page = await db
        .from('place_marks')
        .select(columns)
        .order('user_id')
        .order('place_id')
        .range(start, start + 499)
        .abortSignal(AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]))
      if (controller.signal.aborted) return
      if (page.error) {
        request.current = null
        setLoadError(true)
        return
      }
      data.push(...page.data)
      if (page.data.length < 500) break
    }
    request.current = null
    setLoadError(false)
    setRows(data)
    setFailed((change) => {
      if (!change) return
      const current = data.find((m) => m.user_id === me?.id && m.place_id === change.id)
      // Undoing a repeat can leave visited=true. Never retry against a newer visit.
      if (change.undoRevision !== undefined && current?.revision !== change.undoRevision) return
      return !!current?.[change.field] === change.value ? undefined : change
    })
  }, [db, me?.id])

  useEffect(() => {
    if (!db) return
    void load()
    const channel = db.channel('team-marks')
    for (const event of ['INSERT', 'UPDATE'] as const) {
      channel.on('postgres_changes', { event, schema: 'public', table: 'place_marks' }, load)
    }
    channel.subscribe((status) => {
      if (status === 'SUBSCRIBED') void load()
    })
    const visible = () => {
      if (!document.hidden && !request.current) void load()
    }
    const timer = window.setInterval(visible, 60000)
    window.addEventListener('online', load)
    window.addEventListener('focus', visible)
    document.addEventListener('visibilitychange', visible)
    return () => {
      request.current?.abort()
      saving.current?.abort()
      window.clearInterval(timer)
      window.removeEventListener('online', load)
      window.removeEventListener('focus', visible)
      document.removeEventListener('visibilitychange', visible)
      void db.removeChannel(channel)
    }
  }, [db, load])

  async function save(change: Change) {
    if (!db || !me || !summary || saving.current || loadError) return
    const { id, field, value } = change
    const mine = summary.byPlace.get(id)?.mine
    if (!!mine?.[field] === value) return
    if (change.undoRevision !== undefined && mine?.revision !== change.undoRevision) return
    if (field === 'visited' && !value) change = { ...change, undoRevision: mine?.revision }
    const controller = new AbortController()
    saving.current = controller
    setPending(change)
    setFailed(undefined)
    // Never toggle blindly on retries. A stale revision must not undo another tab's work.
    const query = mine
      ? db
          .from('place_marks')
          .update({ [field]: value })
          .eq('place_id', id)
          .eq('user_id', me.id)
          .eq('revision', mine.revision)
      : db.from('place_marks').insert({ place_id: id, [field]: value })
    const { data, error } = await query
      .select(columns)
      .abortSignal(AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]))
      .single()
    if (controller.signal.aborted) return
    saving.current = null
    setPending(undefined)
    if (error || !data) setFailed(change)
    else {
      setRows((prev) => [...(prev ?? []).filter((r) => r.place_id !== id || r.user_id !== me.id), data])
    }
    void load()
  }
  return team ? { summary, friend, me: team.me, load, save, loadError, pending, failed } : null
}

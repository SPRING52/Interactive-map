import { useCallback, useEffect, useRef, useState } from 'react'
import { useTeam } from './team'
import type { WalkSnapshot } from './walks'

export type Screen = 'start' | 'finish' | 'inbox' | 'diary' | 'stats' | 'detail' | 'edit'
type Command = { op: string; [field: string]: unknown }
export type WalkState = NonNullable<ReturnType<typeof useWalks>>

export function useWalks(reloadMarks?: () => Promise<void>) {
  const team = useTeam(),
    db = team?.db
  const [snapshot, setSnapshot] = useState<WalkSnapshot>()
  const [offline, setOffline] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<'conflict' | 'timeError' | 'saveError'>()
  const [screen, setScreen] = useState<Screen>()
  const [selected, setSelected] = useState('')
  const [popup, setPopup] = useState<number>()
  const [receipt, setReceipt] = useState<number>()
  const [finished, setFinished] = useState<string>()
  const previous = useRef<string | undefined>(undefined)
  const [offset, setOffset] = useState(0)
  const active = snapshot?.walks.find((w) => Date.parse(w.ended_at) > Date.parse(snapshot.now))
  useEffect(() => {
    if (previous.current && previous.current !== active?.id && screen !== 'finish') {
      setFinished(previous.current)
    }
    previous.current = active?.id
  }, [active?.id, screen])
  useEffect(() => {
    if (!finished) return
    const timer = setTimeout(() => setFinished(undefined), 12000)
    return () => clearTimeout(timer)
  }, [finished])
  const request = useRef<AbortController | null>(null)
  const saving = useRef<AbortController | null>(null)
  const lastNotice = useRef<number | undefined>(undefined)
  const pendingRepeat = useRef<Command | undefined>(undefined)
  const load = useCallback(async () => {
    if (!db) return
    request.current?.abort()
    const c = new AbortController()
    request.current = c
    const { data, error } = await db
      .rpc('walk_api', { cmd: { op: 'read' } })
      .abortSignal(AbortSignal.any([c.signal, AbortSignal.timeout(15000)]))
    if (c.signal.aborted) return
    request.current = null
    if (error || !Array.isArray(data?.walks)) {
      setOffline(true)
      return
    }
    const next = data as WalkSnapshot
    setOffline(false)
    setSnapshot(next)
    setOffset(Date.parse(next.now) - Date.now())
    const latest = next.inbox[0]
    if (
      latest &&
      latest.id !== lastNotice.current &&
      !latest.seen &&
      !latest.cancelled &&
      !latest.confirmed
    )
      setPopup(latest.id)
    lastNotice.current = latest?.id
  }, [db])

  useEffect(() => {
    if (!db) return
    const channel = db
      .channel('walk-updates')
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'walk_updates' }, load)
    channel.subscribe((status) => {
      if (status === 'SUBSCRIBED') void load()
    })
    const refresh = () => {
      if (!document.hidden && !request.current) void load()
    }
    refresh()
    const timer = window.setInterval(refresh, 45000)
    document.addEventListener('visibilitychange', refresh)
    window.addEventListener('online', refresh)
    window.addEventListener('focus', refresh)
    return () => {
      request.current?.abort()
      saving.current?.abort()
      clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
      window.removeEventListener('online', refresh)
      window.removeEventListener('focus', refresh)
      void db.removeChannel(channel)
    }
  }, [db, load])
  useEffect(() => {
    if (!active) return
    const deadline = Date.parse(active.ended_at)
    const timer = window.setTimeout(
      () => {
        setSnapshot((s) =>
          s && s.walks.some((w) => w.id === active.id && w.ended_at === active.ended_at)
            ? { ...s, now: active.ended_at }
            : s,
        )
        void load()
      },
      Math.max(0, deadline - Date.now() - offset + 30),
    )
    return () => clearTimeout(timer)
  }, [active, offset, load])
  useEffect(() => {
    if (!popup) return
    const timer = window.setTimeout(() => setPopup(undefined), 8500)
    return () => clearTimeout(timer)
  }, [popup])
  useEffect(() => {
    if (!receipt) return
    const timer = window.setTimeout(() => setReceipt(undefined), 3000)
    return () => clearTimeout(timer)
  }, [receipt])

  function show(next?: Screen, id?: string) {
    if (id) setSelected(id)
    setFinished(undefined)
    setReceipt(undefined)
    setError(undefined)
    setPopup(undefined)
    setScreen(next)
  }
  async function send(cmd: Command) {
    if (!db || saving.current) return false
    const controller = new AbortController()
    saving.current = controller
    setBusy(true)
    setError(undefined)
    const result = await db
      .rpc('walk_api', { cmd })
      .abortSignal(AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]))
    if (controller.signal.aborted) return false
    const ok = !result.error && result.data === true
    if (!ok) {
      const err = result.error
      setError(
        err?.message === 'conflict'
          ? 'conflict'
          : err?.message === 'invalid_time' ||
              ['23P01', '23514', '22007', '22008'].includes(err?.code ?? '')
            ? 'timeError'
            : 'saveError',
      )
    }
    await load()
    if (['confirm', 'repeat'].includes(cmd.op)) await reloadMarks?.()
    if (controller.signal.aborted) return false
    saving.current = null
    setBusy(false)
    return ok
  }
  async function repeat(place: number) {
    const walk = active?.id ?? null
    if (pendingRepeat.current?.place !== place || pendingRepeat.current.walk !== walk)
      pendingRepeat.current = { op: 'repeat', place, walk, id: crypto.randomUUID() }
    if (await send(pendingRepeat.current)) {
      pendingRepeat.current = undefined
      setReceipt(place)
    }
  }
  if (!team) return null
  return {
    snapshot,
    active,
    load,
    offline,
    busy,
    show,
    screen,
    selected,
    send,
    repeat,
    receipt,
    error,
    finished,
    setError,
    offset,
    popup: snapshot?.inbox.find((n) => n.id === popup && !n.cancelled && !n.seen),
    dismiss: () => {
      setPopup(undefined)
      setReceipt(undefined)
      setFinished(undefined)
    },
  }
}

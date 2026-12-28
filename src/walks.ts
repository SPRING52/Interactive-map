export type Walk = {
  id: string
  started_at: string
  ended_at: string
  title: string
  note: string
  revision: number
}
export type Notice = {
  id: number
  place: number
  occurred: string
  seen: boolean
  confirmed: boolean
  cancelled: boolean
  walk: string | null
}
export type WalkSnapshot = {
  now: string
  walks: Walk[]
  inbox: Notice[]
  repeats: { place: number; mine: boolean; day: string; total: number }[]
}
export const zone = 'Europe/Helsinki'
const formatter = new Intl.DateTimeFormat('sv-SE', {
  timeZone: zone,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
})
export function localTime(iso: string | number) {
  return formatter.format(new Date(iso)).replace(' ', 'T')
}
export const dayKey = (iso: string | number) => localTime(iso).slice(0, 10)
export const dateLabel = (iso: string | number) => dayKey(iso).split('-').reverse().join('.')
export const clock = (iso: string) => localTime(iso).slice(11, 19)
export const elapsed = (w: Walk) => Date.parse(w.ended_at) - Date.parse(w.started_at)
export function duration(ms: number) {
  const secs = Math.max(0, Math.floor(ms / 1000))
  return [Math.floor(secs / 3600), Math.floor(secs / 60) % 60, secs % 60]
    .map((n) => String(n).padStart(2, '0'))
    .join(':')
}

// Preserve the exact server timestamp, including the offset of an ambiguous autumn hour.
export function parseHelsinki(value: string, original: string) {
  const key = value.length === 16 ? value + ':00' : value
  if (localTime(original) === key) return original
  for (const offset of ['+02:00', '+03:00']) {
    const ms = Date.parse(key + offset)
    if (Number.isFinite(ms) && localTime(ms) === key) return new Date(ms).toISOString()
  }
  return null
}
export function monthGrid(month: string) {
  const [year, m] = month.split('-').map(Number)
  const first = new Date(Date.UTC(year, m - 1, 1))
  const count = new Date(Date.UTC(year, m, 0)).getUTCDate()
  return Array.from(
    { length: ((first.getUTCDay() + 6) % 7) + count },
    (_, i) => i - ((first.getUTCDay() + 6) % 7) + 1,
  )
}
export function shiftMonth(month: string, delta: number) {
  const d = new Date(month + '-01T00:00:00Z')
  d.setUTCMonth(d.getUTCMonth() + delta)
  return d.toISOString().slice(0, 7)
}
type Period = { count: number; ms: number; repeats: number }
export function walkStats(walks: Walk[], repeats: WalkSnapshot['repeats']) {
  const periods = new Map<string, Period>()
  const period = (name: string) => {
    if (!periods.has(name)) periods.set(name, { count: 0, ms: 0, repeats: 0 })
    return periods.get(name)!
  }
  const total = period('all')
  const longest = new Set<string>(),
    monthly = new Set<string>()
  let maxTime = 0,
    maxCount = 0,
    bestMonth = '',
    bestDate = ''
  for (const w of [...walks].sort((a, b) => Date.parse(a.started_at) - Date.parse(b.started_at))) {
    const day = dayKey(w.started_at)
    const month = day.slice(0, 7)
    for (const key of ['all', day.slice(0, 4), month]) {
      const group = period(key)
      group.count++
      group.ms += elapsed(w)
    }
    if (elapsed(w) > maxTime) {
      longest.add(w.id)
      maxTime = elapsed(w)
      bestDate = day
    }
    if (period(month).count > maxCount) {
      monthly.add(w.id)
      maxCount = period(month).count
      bestMonth = month
    }
  }
  for (const r of repeats)
    for (const key of ['all', r.day.slice(0, 4), r.day.slice(0, 7)]) period(key).repeats += r.total
  const rows = [...periods].filter(([key]) => key !== 'all').sort(([a], [b]) => b.localeCompare(a))
  return { total, longest, monthly, maxTime, maxCount, bestMonth, bestDate, rows }
}

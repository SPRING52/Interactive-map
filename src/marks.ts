import type { Place } from './model'
import type { Profile } from './team'

export type Flag = 'visited' | 'favorite' | 'wanted'
export type Mark = Record<Flag, boolean> & { user_id: string; place_id: number; revision: number }
export type Visit = 'nobody' | 'mine' | 'friend' | 'both'
export type MarkFilter = Visit | 'missingMe' | 'missingFriend' | 'favorite' | 'wanted'
export type Summary = {
  mine?: Mark
  friend?: Mark
  state: Visit
  color: string
}

export function summarize(places: Place[], rows: Mark[], me: Profile, friend?: Profile) {
  const byPlace = new Map<number, Summary>()
  const opened = new Set<string>()
  const own = new Map(rows.filter((r) => r.user_id === me.id).map((r) => [r.place_id, r]))
  const other = new Map(rows.filter((r) => r.user_id === friend?.id).map((r) => [r.place_id, r]))
  let count = 0
  for (const p of places) {
    const mine = own.get(p.id),
      theirs = other.get(p.id)
    const state = mine?.visited
      ? theirs?.visited
        ? 'both'
        : 'mine'
      : theirs?.visited
        ? 'friend'
        : 'nobody'
    if (state !== 'nobody') {
      count++
      opened.add(p.area)
    }
    const color =
      state === 'both'
        ? '#8045ca'
        : state === 'mine'
          ? me.color
          : state === 'friend'
            ? friend!.color
            : '#ffffff'
    byPlace.set(p.id, { mine, friend: theirs, state, color })
  }
  return { byPlace, opened, count }
}

export function acceptsMark(info: Summary | undefined, filter: MarkFilter | '') {
  if (!filter) return true
  if (!info) return false
  if (filter === 'missingMe') return !info.mine?.visited
  if (filter === 'missingFriend') return !info.friend?.visited
  if (filter === 'favorite' || filter === 'wanted')
    return !!(info.mine?.[filter] || info.friend?.[filter])
  return info.state === filter
}

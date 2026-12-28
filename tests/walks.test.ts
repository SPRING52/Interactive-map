import { describe, it, expect } from 'vitest'
import {
  walkStats,
  parseHelsinki,
  elapsed,
  dayKey,
  localTime,
  duration,
  shiftMonth,
  monthGrid,
  type Walk,
} from '../src/walks'

const walk = (id: string, start: string, end: string): Walk => ({
  id,
  started_at: start,
  ended_at: end,
  title: '',
  note: '',
  revision: 1,
})
describe('Shared walk diary', () => {
  it('uses Helsinki dates, real elapsed time and both offsets of the repeated autumn hour', () => {
    const spring = walk('a', '2026-03-29T00:30:00Z', '2026-03-29T01:30:00Z')
    expect(localTime(spring.started_at)).toBe('2026-03-29T02:30:00')
    expect(localTime(spring.ended_at)).toBe('2026-03-29T04:30:00')
    expect(parseHelsinki('2026-03-29T03:30', spring.started_at)).toBeNull()
    expect(duration(elapsed(spring))).toBe('01:00:00')
    for (const hour of ['00', '01']) {
      const original = '2026-10-25T' + hour + ':30:00.234Z'
      expect(parseHelsinki('2026-10-25T03:30', original)).toBe(original)
    }
    expect(dayKey('2026-12-31T22:30:00Z')).toBe('2027-01-01')
    expect(duration(371000000)).toBe('103:03:20')
  })
  it('renders leap February and moves across calendar years', () => {
    expect(shiftMonth('2026-12', 1)).toBe('2027-01')
    expect(shiftMonth('2027-01', -1)).toBe('2026-12')
    expect(monthGrid('2028-02').at(-1)).toBe(29)
    expect(monthGrid('2026-06')[0]).toBe(1)
    expect(monthGrid('2026-02').indexOf(1)).toBe(6)
  })
  it('recalculates records, counts each shared walk once and separates repeat visits', () => {
    const a = walk('a', '2026-12-31T21:59Z', '2026-12-31T22:59Z')
    const b = walk('b', '2027-01-02T10:00Z', '2027-01-02T11:00Z')
    const c = walk('c', '2027-01-03T10:00Z', '2027-01-03T13:00Z')
    const result = walkStats(
      [c, b, a],
      [
        { place: 1, mine: true, day: '2027-01-01', total: 4 },
        { place: 1, mine: false, day: '2026-11-01', total: 2 },
      ],
    )
    expect(result.total).toEqual({ count: 3, ms: 18000000, repeats: 6 })
    expect(result.rows.find(([k]) => k === '2026')?.[1]).toEqual({ count: 1, ms: 3600000, repeats: 2 })
    expect(result.bestMonth).toBe('2027-01')
    expect([...result.monthly]).toEqual(['a', 'c'])
    expect([...result.longest]).toEqual(['a', 'c'])
    expect(walkStats([a, b, { ...c, ended_at: '2027-01-03T10:30Z' }], []).maxTime).toBe(3600000)
    expect(walkStats([], []).total.count).toBe(0)
  })
})

import { describe, expect, it, vi } from 'vitest'
import { areaAt, areaPainter } from '../src/mapAreas'
import { acceptsMark, summarize } from '../src/marks'
import { points, style } from '../src/style'
import { version } from '../src/Art'
import { readFileSync } from 'node:fs'
import { booleanPointInPolygon } from '@turf/boolean-point-in-polygon'
import { cities, locate, similar, hierarchy, matches, type Data } from '../src/model'
import { amount } from '../src/i18n'
import { description, photos } from '../src/PlaceInfo'
const load = (key: string) => JSON.parse(readFileSync('public/data/' + key + '.json', 'utf8'))
const data: Data = { areas: load('areas'), places: load('places') }
const { shapes, below, path, contains } = hierarchy(data)
const areas: Data['areas']['features'] = JSON.parse(readFileSync('data/municipal.json', 'utf8')).features
const originals = new Map(areas.map((a) => [a.properties.id, a]))
const oodi = data.places.find((p) => p.id === 51342)!
it('keeps Espoo blue and opened districts green in both map themes', () => {
  const espoo = cities.find((c) => c.code === '049')!
  expect(espoo.color).toBe('#2667ee')
  for (const dark of [true, false]) {
    const layers = style(data.areas, dark).layers
    for (const id of ['selection', 'borders', 'districts'])
      expect(JSON.stringify(layers.find((l) => l.id === id)?.paint)).toContain(espoo.color)
    expect(layers.find((l) => l.id === 'opened')?.paint).toMatchObject({ 'fill-color': '#17dba3' })
  }
})
it('resolves team points against full polygons and checks nearby names without counting self', () => {
  expect(locate(data.areas, [24.711, 60.215])?.city).toBe('235')
  expect(locate(data.areas, [24.93, 60.05])?.city).toBe('091')
  expect(locate(data.areas, [0, 0])).toBeUndefined()
  expect(locate(data.areas, [24.69076334, 60.21957861])).toBeUndefined()
  expect(similar([oodi], 'other', [oodi.xy[0] + 0.0004, oodi.xy[1]])).toEqual([oodi])
  expect(similar([oodi], oodi.name.toUpperCase(), [24.711, 60.215])).toEqual([oodi])
  expect(similar([oodi], oodi.name, oodi.xy, oodi.id)).toEqual([])
})
it('keeps unique local address suggestions within their recorded city', () => {
  const entries: [string, string, string, number, number][] = load('addresses')
  const unique = new Set<string>()
  for (const [fi, , city, x, y] of entries) {
    if (!booleanPointInPolygon([x, y], shapes.get('0-' + city)!, { ignoreBoundary: true }))
      throw Error(fi)
    unique.add(city + fi.toLowerCase())
  }
  expect(unique.size).toBe(entries.length)
  expect(new Set(entries.map((row) => row[2])).size).toBe(4)
})
it('shows the latest release from CHANGE_LOG.md', () => {
  const log = readFileSync('CHANGE_LOG.md', 'utf8')
  expect(log.match(/^## (\S+)/m)?.[1]).toBe(version)
})
describe('Team visits', () => {
  const me = { id: 'a', color: '#1244de', nickname: 'A', avatar: 'bike' as const }
  const friend = { ...me, id: 'b', color: '#117744' }
  const mine = {
    user_id: me.id,
    place_id: oodi.id,
    visited: true,
    favorite: false,
    wanted: true,
    revision: 1,
  }
  const theirs = { ...mine, user_id: friend.id, wanted: false, favorite: true }
  it('switches perspective while keeping the visitor color and shared filters', () => {
    const view = (rows: (typeof mine)[], a = me, b = friend) =>
      summarize([oodi], rows, a, b).byPlace.get(oodi.id)!
    expect(view([]).state).toBe('nobody')
    expect(view([mine])).toMatchObject({ state: 'mine', color: me.color })
    const reversed = view([mine], friend, me)
    expect(reversed).toMatchObject({ state: 'friend', color: me.color })
    expect(acceptsMark(reversed, 'missingMe')).toBe(true)
    expect(acceptsMark(reversed, 'missingFriend')).toBe(false)
    const both = view([mine, theirs])
    for (const f of ['favorite', 'wanted', 'both'] as const) expect(acceptsMark(both, f)).toBe(true)
    expect(points([oodi]).features[0].properties).not.toHaveProperty('visit')
    expect(points([oodi], new Map([[oodi.id, both]])).features[0].properties.visit).toBe('both')
  })
  it('counts unique places and closes a district only after its last visit is undone', () => {
    const extra = { ...theirs, place_id: 20444 }
    const team = (...rows: (typeof mine)[]) => summarize(data.places, rows, me, friend)
    expect(team(mine, theirs, extra)).toMatchObject({ count: 2, opened: new Set([oodi.area]) })
    const undo = { ...mine, visited: false }
    expect(team(undo, extra)).toMatchObject({ count: 1, opened: new Set([oodi.area]) })
    expect(team(undo, { ...extra, visited: false })).toMatchObject({ count: 0, opened: new Set() })
    const map = { setFeatureState: vi.fn(), removeFeatureState: vi.fn() }
    const paint = areaPainter(map, data.areas)
    paint(oodi.area, [], false, undefined, team(mine).opened)
    paint(undefined, [], true, undefined, team(mine).opened)
    expect(map.setFeatureState).toHaveBeenLastCalledWith(
      { source: 'areas', id: oodi.area },
      expect.objectContaining({ selected: false, opened: true }),
    )
    paint(undefined, [], true, undefined, team(undo).opened)
    expect(map.removeFeatureState).toHaveBeenCalledWith({ source: 'areas', id: oodi.area })
  })
})
describe('Seutukartta', () => {
  it('keeps unique hierarchical keys and city totals', () => {
    expect(areas.length).toBe(data.areas.features.length)
    expect(
      cities.map(
        (c) => areas.filter((f) => f.properties.city === c.code && f.properties.level === 3).length,
      ),
    ).toEqual([148, 88, 61, 9])
    for (const f of areas) if (f.properties.parent) expect(shapes.has(f.properties.parent)).toBe(true)
  })
  it('does not count the enclave or its shared border twice', () => {
    const k = originals.get('0-235')!,
      e = originals.get('0-049')!
    expect(booleanPointInPolygon([24.725943, 60.21083], k)).toBe(true)
    expect(booleanPointInPolygon([24.725943, 60.21083], e)).toBe(false)
    for (const shape of [k, e])
      expect(booleanPointInPolygon([24.69076334, 60.21957861], shape, { ignoreBoundary: true })).toBe(
        false,
      )
  })
  it('maps every place to one smallest area and its municipality', () => {
    const small = areas.filter((a) => a.properties.level === 3)
    expect(new Set(data.places.map((p) => p.id)).size).toBe(data.places.length)
    for (const name of ['Karjakaivon', 'Luukin', 'Pirttimäen', 'Talosaaren']) {
      expect(data.places.filter((p) => p.name === name + ' ulkoilualue')).toHaveLength(1)
    }
    for (const p of data.places) {
      const ids = small
        .filter((a) => booleanPointInPolygon(p.xy, a, { ignoreBoundary: true }))
        .map((a) => a.properties.id)
      expect(ids).toEqual([p.area])
      expect(contains('0-' + p.city, p)).toBe(true)
      expect(booleanPointInPolygon(p.xy, originals.get('0-' + p.city)!)).toBe(true)
      expect(booleanPointInPolygon(p.xy, shapes.get(p.area)!, { ignoreBoundary: true })).toBe(true)
    }
  })
  it('preserves the island and Oodi locations', () => {
    expect(oodi.xy).toEqual([24.938158, 60.17397])
    expect(path(oodi.area).map((a) => a.name)).toEqual(['Helsinki', 'Eteläinen', 'Vironniemi', 'Kluuvi'])
    const island = data.places.find((p) => p.name === 'Suomenlinna-museo')!
    expect(shapes.get(island.area)?.properties.name).toBe('Suomenlinna')
  })
  it('uses landmarks inside each of the four Kauniainen zones without renaming source features', () => {
    const anchors = [
      ['Keskusta', 24.725943, 60.21083],
      ['Kasavuori', 24.703726, 60.214138],
      ['Granibacken', 24.703733, 60.221252],
      ['Gallträsk', 24.73191, 60.217194],
    ] as const
    for (const [i, [name, lon, lat]] of anchors.entries()) {
      const zone = below('0-235').find((f) => booleanPointInPolygon([lon, lat], f))!
      expect(zone.properties.name).toBe(name)
      expect(zone.properties.originalName).toBe('№ 00' + (i + 1))
      expect(originals.get(zone.properties.id)?.properties.name).toBe(zone.properties.originalName)
    }
  })
  it('skips redundant levels and keeps small area codes', () => {
    expect(below('0-235')).toHaveLength(4)
    expect(below('2-0924061000')).toEqual([])
    expect(path('3-2351001002').map((a) => a.name)).toEqual(['Kauniainen', 'Keskusta', '№ 002'])
    expect(below().length).toBe(4)
    expect(data.places.filter((p) => p.city === '235' && contains('0-049', p))).toHaveLength(0)
    expect(cities.map((c) => data.places.filter((p) => contains('0-' + c.code, p)).length)).toEqual([
      109, 55, 25, 7,
    ])
  })
  it('keeps the complete official geometry, including the sea and forest', () => {
    for (const f of areas) {
      const displayed = shapes.get(f.properties.id)!
      expect(displayed.bbox).toEqual(f.bbox)
      expect(JSON.stringify(displayed.geometry) === JSON.stringify(f.geometry)).toBe(true)
    }
    const active = data.areas.features.filter((f) => f.properties.level === 3)
    const onMap = (xy: number[]) => active.some((f) => booleanPointInPolygon(xy, f))
    expect(onMap([24.93, 60.05])).toBe(true)
    expect(onMap([24.515, 60.29])).toBe(true)
    expect(onMap([24.945707, 60.17548])).toBe(true)
    expect(onMap([24.724676, 60.208275])).toBe(true)
    expect(below('2-0916603000').some((a) => a.properties.name === 'Aluemeri')).toBe(true)
  })
  it('selects the same visible level from overlapping map hits in either order', () => {
    for (const p of data.places) {
      const hits = data.areas.features
        .filter((f) => booleanPointInPolygon(p.xy, f))
        .map((f) => f.properties)
      let parent
      for (const child of path(p.area)) {
        expect(areaAt(hits, parent, below(parent?.properties.id))).toBe(child.id)
        expect(areaAt(hits.reverse(), parent, below(parent?.properties.id))).toBe(child.id)
        parent = shapes.get(child.id)
      }
    }
  })
  it('keeps the active depth across boundaries, including the Kauniainen enclave', () => {
    const pick = (from: string, xy: number[]) => {
      const hits = data.areas.features
        .filter((f) => booleanPointInPolygon(xy, f))
        .map((f) => f.properties)
      const target = areaAt(hits, shapes.get(from), below(from))
      expect(areaAt(hits.reverse(), shapes.get(from), below(from))).toBe(target)
      return target
    }
    const inside = [24.703, 60.216],
      outside = [24.75, 60.23]
    expect(pick('0-091', inside)).toBe('0-235')
    expect(pick('0-049', inside)).toBe('0-235')
    expect(pick('1-0491000000', inside)).toBe('0-235')
    expect(pick('0-235', outside)).toBe('0-049')
    expect(pick('0-235', inside)).toBe('2-2351002000')
    expect(pick('2-0491015000', inside)).toBe('2-2351002000')
    expect(pick('3-0491015151', inside)).toBe('3-2351002004')
    expect(pick('3-2351002004', inside)).toBeUndefined()
    expect(pick('3-2351002004', [24.718, 60.2135])).toBe('3-2351002005')
    expect(pick('3-2351002004', outside)).toBe('3-0491015151')
    expect(pick('3-2351002004', [0, 0])).toBeUndefined()
  })
  it('keeps hit geometry fixed and only repaints changed highlights', () => {
    const map = { setFeatureState: vi.fn(), removeFeatureState: vi.fn() }
    const paint = areaPainter(map, data.areas)
    paint('0-049', [], true)
    expect(map.setFeatureState).toHaveBeenCalledWith(
      { source: 'areas', id: '1-0491000000' },
      { interior: true },
    )
    map.setFeatureState.mockClear()
    for (let i = 0; i < 100; i++) paint('0-049', [], true)
    expect(map.setFeatureState).not.toHaveBeenCalled()
    expect(map.removeFeatureState).not.toHaveBeenCalled()
    paint('0-091', [], true)
    expect(map.removeFeatureState).toHaveBeenCalledWith({ source: 'areas', id: '0-049' })
    const trail = data.places.find((p) => p.name === 'Sorlammen luontopolku')!
    paint(trail.area, [], false, trail.area)
    expect(map.setFeatureState).toHaveBeenCalledWith(
      { source: 'areas', id: trail.area },
      { selected: true, opened: true },
    )
    paint(trail.area, [], false)
    expect(map.setFeatureState).toHaveBeenLastCalledWith(
      { source: 'areas', id: trail.area },
      expect.objectContaining({ selected: true, opened: false }),
    )
  })
})
it('supports local Swedish names, addresses, diacritics and plurals', () => {
  expect(matches(oodi, 'centrumbibliotek')).toBe(true)
  expect(matches(oodi, 'Toolonlahdenkatu 4')).toBe(true)
  expect(amount(11, 'ru')).toBe('11 мест')
  expect(amount(22, 'uk')).toBe('22 місця')
})
it('provides localised descriptions and attributed HTTPS photos', () => {
  for (const p of data.places) {
    for (const lang of ['ru', 'uk', 'don'] as const)
      expect(description(p, lang, shapes.get(p.area)!.properties.name).length).toBeGreaterThan(10)
    if (photos[p.id]) {
      const photo = photos[p.id]
      expect(photo.url).toMatch(/^https:/)
      expect(photo.source).toMatch(/^https:/)
      expect(photo.credit).toBeTruthy()
      expect(photo.license).toBeTruthy()
    }
  }
  expect(Object.keys(photos)).toHaveLength(100)
})

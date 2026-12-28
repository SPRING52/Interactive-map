import { booleanPointInPolygon } from '@turf/boolean-point-in-polygon'
import type { Feature, FeatureCollection, Polygon, MultiPolygon } from 'geojson'

export type XY = [number, number]
export type Kind =
  | 'park'
  | 'beach'
  | 'sight'
  | 'fun'
  | 'food'
  | 'view'
  | 'shop'
  | 'abandoned'
  | 'secret'
  | 'photo'
  | 'custom'
export type Place = {
  id: number
  name: string
  sv: string
  owner?: string
  revision?: number
  description?: string
  category?: string
  symbol?: string
  address: string
  kind: Kind
  xy: XY
  area: string
  city: string
}
export type Area = {
  id: string
  name: string
  originalName?: string
  sv: string
  level: number
  parent: string | null
  city: string
}
export type Shape = Feature<Polygon | MultiPolygon, Area>
export type Areas = FeatureCollection<Polygon | MultiPolygon, Area>
export type Data = { areas: Areas; places: Place[] }
export type View = { area?: string; place?: number; group?: number[] }
export const cities = [
  { code: '091', name: 'Helsinki', xy: [24.968, 60.192] as XY, color: '#ff714f' },
  { code: '049', name: 'Espoo', xy: [24.66, 60.224] as XY, color: '#15c4a4' },
  { code: '092', name: 'Vantaa', xy: [25.013, 60.316] as XY, color: '#a587ff' },
  { code: '235', name: 'Kauniainen', xy: [24.71, 60.215] as XY, color: '#f3b12b' },
]

// Navigation labels for the four unnamed Seutukartta statistical areas.
// Keep the source polygons, IDs and the nine smaller visit areas unchanged.
const kauniainenLabels = new Map([
  ['2-2351001000', 'Keskusta'],
  ['2-2351002000', 'Kasavuori'],
  ['2-2351003000', 'Granibacken'],
  ['2-2351004000', 'Gallträsk'],
])

function navigationShape(shape: Shape): Shape {
  const area = shape.properties
  const name = kauniainenLabels.get(area.id)
  if (!name || !area.name.startsWith('№ ')) return shape
  return { ...shape, properties: { ...area, name, originalName: area.name } }
}

export function placeAreaLabel(area: Area) {
  return kauniainenLabels.get(area.parent ?? '') ?? area.name
}

export function hierarchy(data: Data) {
  const shapes = new Map(data.areas.features.map((f) => [f.properties.id, navigationShape(f)]))
  const children = new Map<string, Shape[]>()
  for (const f of shapes.values()) {
    const key = f.properties.parent ?? ''
    if (!children.has(key)) children.set(key, [])
    children.get(key)!.push(f)
  }
  function below(key = ''): Shape[] {
    const list = children.get(key) ?? []
    if (list.length === 1) return below(list[0].properties.id)
    return list
  }
  function path(id?: string) {
    const chain: Area[] = []
    let a = shapes.get(id ?? '')?.properties
    while (a) {
      if ((children.get(a.parent ?? '')?.length ?? 0) > 1) chain.unshift(a)
      a = shapes.get(a.parent ?? '')?.properties
    }
    return chain
  }
  function contains(key: string | undefined, p: Place) {
    if (!key) return true
    let a = shapes.get(p.area)?.properties
    while (a) {
      if (a.id === key) return true
      a = shapes.get(a.parent ?? '')?.properties
    }
    return false
  }
  return { shapes, below, path, contains }
}
export const normalized = (value: string) =>
  value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
export const matches = (p: Place, q: string) =>
  normalized([p.name, p.sv, p.address, p.category].join(' ')).includes(normalized(q))

export function locate(areas: Areas, xy: XY) {
  if (!xy.every(Number.isFinite)) return
  const hits = areas.features.filter(
    (f) => f.properties.level === 3 && booleanPointInPolygon(xy, f, { ignoreBoundary: true }),
  )
  if (hits.length !== 1) return
  return hits[0].properties
}
export function similar(places: Place[], name: string, [x, y]: XY, except?: number) {
  return places.filter(
    (p) =>
      p.id !== except &&
      (normalized(p.name) === normalized(name) ||
        Math.hypot((p.xy[0] - x) * 55500, (p.xy[1] - y) * 111000) < 50),
  )
}

import type { Feature, FeatureCollection, Polygon, MultiPolygon } from 'geojson'

export type XY = [number, number]
export type Kind = 'park' | 'beach' | 'sight' | 'fun'
export type Place = {
  id: number
  name: string
  sv: string
  address: string
  kind: Kind
  xy: XY
  area: string
  city: string
}
export type Area = {
  id: string
  name: string
  sv: string
  level: number
  parent: string | null
  city: string
  section: string
}
export type Shape = Feature<Polygon | MultiPolygon, Area>
export type Areas = FeatureCollection<Polygon | MultiPolygon, Area>
export type Data = { areas: Areas; places: Place[] }
export type View = { area?: string; place?: number; group?: number[] }
export const cities = [
  { code: '091', name: 'Helsinki', xy: [24.968, 60.192] as XY, color: '#ff714f' },
  { code: '049', name: 'Espoo', xy: [24.66, 60.224] as XY, color: '#15c4a4' },
  { code: '092', name: 'Vantaa', xy: [25.013, 60.316] as XY, color: '#a587ff' },
]
export const section = (municipality: string) => (municipality === '235' ? '049' : municipality)

export function hierarchy(data: Data) {
  const shapes = new Map(data.areas.features.map((f) => [f.properties.id, f]))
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
  normalized([p.name, p.sv, p.address].join(' ')).includes(normalized(q))

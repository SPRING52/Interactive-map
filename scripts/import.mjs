import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { booleanPointInPolygon } from '@turf/boolean-point-in-polygon'

const cities = ['091', '049', '092', '235']
const levels = ['kuntarajat', 'suuralue', 'tilastoalue', 'pienalue']
const base =
  'https://kartta.hel.fi/ws/geoserver/avoindata/wfs?service=WFS&version=2.0.0&request=GetFeature&typeNames=avoindata:Seutukartta_aluejako_'
await mkdir('.cache', { recursive: true })
await mkdir('public/data', { recursive: true })

async function source(key, url) {
  const path = '.cache/' + key + '.json'
  if (process.argv.includes('--cached')) return JSON.parse(await readFile(path, 'utf8'))
  const res = await fetch(url, { signal: AbortSignal.timeout(90000) })
  if (!res.ok) throw Error(url + ' ' + res.status)
  const data = await res.json()
  await writeFile(path, JSON.stringify(data))
  return data
}

const areas = []
for (const [level, layer] of levels.entries()) {
  const data = await source(layer, base + layer + '&outputFormat=application/json&srsName=EPSG:4326')
  if (data.numberMatched !== data.numberReturned) throw Error('Incomplete WFS ' + layer)
  for (const { geometry, properties: p } of data.features) {
    if (!cities.includes(p.kunta)) continue
    const id = level + '-' + (p.kokotun ?? p.kunta)
    const parent = [
      null,
      '0-' + p.kunta,
      '1-' + p.kunta + p.suur + '000000',
      '2-' + p.kokotun?.slice(0, 7) + '000',
    ][level]
    if (level && !areas.some((a) => a.properties.id === parent)) throw Error('Unknown parent ' + id)
    if (areas.some((a) => a.properties.id === id)) throw Error('Duplicate ' + id)
    const bounds = [180, 90, -180, -90]
    for (const [x, y] of geometry.coordinates.flat(geometry.type === 'Polygon' ? 1 : 2)) {
      if (!(x > 24 && x < 26 && y > 59 && y < 61)) throw Error('Unexpected CRS')
      bounds[0] = Math.min(bounds[0], x)
      bounds[1] = Math.min(bounds[1], y)
      bounds[2] = Math.max(bounds[2], x)
      bounds[3] = Math.max(bounds[3], y)
    }
    const name = p.nimi || '№ ' + (p.pien ?? p.tila)
    areas.push({
      type: 'Feature',
      geometry,
      bbox: bounds,
      properties: { id, parent, level, city: p.kunta, name, sv: p.nimi_r ?? '' },
    })
  }
}
const extra = new Map([
  ...[20458, 20459, 20476, 20609, 20736, 20891, 20984].map((id) => [id, 'food']),
  ...[32358, 32359, 32360].map((id) => [id, 'shop']),
  ...[
    39291, 39674, 39795, 53583, 53584, 53586, 53969, 71426, 71427, 71639, 71642, 71678, 71681, 71682,
    71683, 77690, 79550, 80988,
  ].map((id) => [id, 'view']),
])
const rules = [
  ['beach', /\buimaranta$/i],
  [
    'park',
    /luontopolku$|arboretum$|kasvitieteellinen puutarha$|ruusutarha$|talvipuutarha$|ulkoilualue$|luontokeskus$|^Hurtigin puisto$|^Stenbergin puisto$/i,
  ],
  ['fun', /uimahalli$|eläintarha$|^Heureka,|^Granibacken$/i],
  [
    'sight',
    /museo$|taidehalli$|kulttuurikeskus$|taidemuseo (HAM|Artsi)$|^Keskustakirjasto Oodi$|^Kauniaisten kirjasto$|^Villa Junghans$/i,
  ],
]
const units = await source('units', 'https://www.hel.fi/palvelukarttaws/rest/v4/unit/?format=json')
const places = []
// Same outdoor recreation areas, older Service Map records with differing pins.
const superseded = new Map([
  [50866, 45578],
  [50889, 45580],
  [50899, 45575],
  [50908, 45577],
])
const byId = new Map(units.map((u) => [u.id, u]))
const small = areas.filter((a) => a.properties.level === 3)
for (const u of units) {
  const replacement = byId.get(superseded.get(u.id))
  if (replacement && replacement.name_fi === u.name_fi && replacement.modified_time >= u.modified_time)
    continue
  const name = u.name_fi?.trim()
  const kind = extra.get(u.id) ?? rules.find(([, re]) => re.test(name))?.[0]
  if (!kind || /latauspiste/i.test(name)) continue
  const xy = [u.longitude, u.latitude]
  if (!xy.every(Number.isFinite)) continue
  const matches = small.filter((a) => booleanPointInPolygon(xy, a, { ignoreBoundary: true }))
  if (matches.length !== 1) continue
  const { id: area, city } = matches[0].properties
  if (
    places.some(
      (p) =>
        p.id === u.id ||
        (p.name === name && Math.hypot((p.xy[0] - xy[0]) * 55500, (p.xy[1] - xy[1]) * 111000) < 150),
    )
  )
    continue
  places.push({
    id: u.id,
    name,
    sv: u.name_sv ?? '',
    address: [u.street_address_fi, u.street_address_sv].filter(Boolean).join(' '),
    kind,
    xy,
    area,
    city,
  })
}
for (const city of cities) {
  const counts = levels.map(
    (_, i) => areas.filter((a) => a.properties.city === city && a.properties.level === i).length,
  )
  const count = places.filter((p) => p.city === city).length
  if (!count || counts.includes(0)) throw Error('Missing data ' + city)
  console.log(city, counts, count)
}
const geometry = JSON.stringify({ type: 'FeatureCollection', features: areas })
await mkdir('data', { recursive: true })
await writeFile('data/municipal.json', geometry)
await writeFile('public/data/areas.json', geometry)
await writeFile('public/data/places.json', JSON.stringify(places))

// Only public street addresses and approximate positions, no unit contacts or descriptions.
const addresses = new Map()
const addressPattern = /^[\p{L} .’'-]{2,65} [0-9]{1,4}(?:[-–][0-9]{1,4})? *[a-zA-Z]?$/u
const citiesByName = new Map(
  areas.filter((a) => a.properties.level === 0).map((a) => [a.properties.name.toLowerCase(), a]),
)
for (const u of units) {
  const street = u.street_address_fi?.trim()
  const city = citiesByName.get(u.address_city_fi?.trim().toLowerCase())
  if (!street || !city || !addressPattern.test(street)) continue
  const key = city.properties.city + ' ' + street.toLowerCase()
  if (addresses.has(key)) continue
  const xy = [u.longitude, u.latitude]
  if (!xy.every(Number.isFinite) || !booleanPointInPolygon(xy, city, { ignoreBoundary: true })) continue
  const hits = small.filter(
    (a) =>
      a.properties.city === city.properties.city &&
      booleanPointInPolygon(xy, a, { ignoreBoundary: true }),
  )
  if (hits.length !== 1) continue
  const sv = u.street_address_sv?.trim()
  addresses.set(key, [street, sv && addressPattern.test(sv) ? sv : '', city.properties.city, ...xy])
}
await writeFile('public/data/addresses.json', JSON.stringify([...addresses.values()]))
console.log('addresses', addresses.size)

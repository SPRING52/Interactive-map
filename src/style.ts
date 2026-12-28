import type {
  StyleSpecification,
  LayerSpecification,
  FilterSpecification,
  ExpressionSpecification,
} from 'maplibre-gl'
import type { Areas, Place } from './model'
import { cities } from './model'
import { districtId } from './mapAreas'
import type { Summary } from './marks'

export function points(places: Place[], marks?: Map<number, Summary>) {
  return {
    type: 'FeatureCollection' as const,
    features: places.map((p) => {
      const info = marks?.get(p.id)
      return {
        type: 'Feature' as const,
        geometry: { type: 'Point' as const, coordinates: p.xy },
        properties: {
          id: p.id,
          kind: p.kind,
          ...(info && { visit: info.state, color: info.color }),
        },
      }
    }),
  }
}

export function style(areas: Areas, dark: boolean): StyleSpecification {
  const land = dark ? '#263648' : '#f3efe4'
  const park = dark ? '#224339' : '#beddb9'
  const sea = dark ? '#0c1b31' : '#a3d8ea'
  const text = dark ? '#ecf1f5' : '#3e4c62'
  const road = dark ? '#596879' : '#fff'
  const line = dark ? '#889aa9' : '#c6c6bd'
  const accent = dark ? '#ff875f' : '#e5522c'
  const byCity: ExpressionSpecification = [
    'match',
    ['get', 'section'],
    cities[0].code,
    cities[0].color,
    ...cities.slice(1).flatMap((c) => [c.code, c.color]),
    accent,
  ]
  const major: FilterSpecification = ['in', 'class', 'motorway', 'trunk', 'primary', 'secondary']
  const layers: LayerSpecification[] = [
    { id: 'base', type: 'background', paint: { 'background-color': land } },
    {
      id: 'forest',
      source: 'world',
      'source-layer': 'landcover',
      type: 'fill',
      paint: { 'fill-color': park, 'fill-opacity': 0.8 },
    },
    {
      id: 'greens',
      source: 'world',
      'source-layer': 'park',
      type: 'fill',
      paint: { 'fill-color': park },
    },
    {
      id: 'urban',
      source: 'world',
      'source-layer': 'landuse',
      type: 'fill',
      filter: ['in', 'class', 'residential', 'industrial', 'commercial'],
      paint: { 'fill-color': dark ? '#3b4352' : '#dfdcd9', 'fill-opacity': 0.65 },
    },
    { id: 'sea', source: 'world', 'source-layer': 'water', type: 'fill', paint: { 'fill-color': sea } },
    // Keep the coastline visible through the same tint on land and water.
    {
      id: 'cities',
      source: 'areas',
      type: 'fill',
      filter: ['==', 'level', 0],
      paint: { 'fill-color': byCity, 'fill-opacity': 0.14 },
    },
    {
      id: 'mask',
      source: 'areas',
      type: 'fill',
      filter: ['==', 'level', 3],
      paint: {
        'fill-color': dark ? '#354051' : '#c2c8ce',
        'fill-opacity': ['case', ['boolean', ['feature-state', 'opened'], false], 0, 0.38],
        'fill-antialias': false,
      },
    },
    {
      id: 'river',
      source: 'world',
      'source-layer': 'waterway',
      type: 'line',
      paint: { 'line-color': sea, 'line-width': 2 },
    },
    {
      id: 'buildings',
      source: 'world',
      'source-layer': 'building',
      type: 'fill',
      minzoom: 13,
      paint: { 'fill-color': dark ? '#4a576a' : '#d5cdc6', 'fill-outline-color': line },
    },
    {
      id: 'streets',
      source: 'world',
      'source-layer': 'transportation',
      type: 'line',
      minzoom: 10,
      filter: ['!in', 'class', 'ferry', 'rail', 'transit', 'motorway', 'trunk', 'primary', 'secondary'],
      paint: {
        'line-color': road,
        'line-width': ['interpolate', ['linear'], ['zoom'], 10, 0.4, 14, 2, 18, 8],
      },
    },
    {
      id: 'casing',
      source: 'world',
      'source-layer': 'transportation',
      type: 'line',
      filter: major,
      paint: {
        'line-color': line,
        'line-width': ['interpolate', ['linear'], ['zoom'], 8, 0.8, 12, 4, 16, 12],
      },
    },
    {
      id: 'roads',
      source: 'world',
      'source-layer': 'transportation',
      type: 'line',
      filter: major,
      paint: {
        'line-color': dark ? '#8a98a6' : '#fffef7',
        'line-width': ['interpolate', ['linear'], ['zoom'], 8, 0.5, 12, 2.5, 16, 10],
      },
    },
    {
      id: 'districts',
      source: 'areas',
      type: 'fill',
      // This permanent hit layer covers all levels, even while the highlight changes.
      paint: {
        'fill-color': byCity,
        'fill-opacity': ['case', ['boolean', ['feature-state', 'interior'], false], 0.07, 0],
        'fill-antialias': false,
      },
    },
    {
      id: 'borders',
      source: 'areas',
      type: 'line',
      filter: ['all', ['==', 'level', 0], ['!=', 'city', '235']],
      paint: {
        'line-color': byCity,
        'line-width': ['interpolate', ['linear'], ['zoom'], 8, 1, 12, 2.4],
      },
    },
    {
      id: 'peers',
      source: 'areas',
      type: 'line',
      filter: ['==', 'level', -1],
      paint: {
        'line-color': dark ? '#d6e5fa' : '#364860',
        'line-width': 1.15,
        'line-opacity': 0.6,
      },
    },
    {
      id: 'interior',
      source: 'areas',
      type: 'line',
      paint: {
        'line-color': dark ? '#f2f5ff' : '#495463',
        'line-opacity': ['case', ['boolean', ['feature-state', 'interior'], false], 0.85, 0],
        'line-width': 1.4,
        'line-dasharray': [4, 3],
      },
    },
    {
      id: 'kauniainen',
      source: 'areas',
      type: 'line',
      filter: ['==', 'id', districtId],
      paint: {
        'line-color': dark ? '#ffca64' : '#a95b06',
        'line-width': ['interpolate', ['linear'], ['zoom'], 8, 1.3, 12, 2.5],
      },
    },
    {
      id: 'selection',
      source: 'areas',
      type: 'line',
      paint: {
        'line-color': byCity,
        'line-width': 2.5,
        'line-opacity': ['case', ['boolean', ['feature-state', 'selected'], false], 1, 0],
      },
    },
    {
      id: 'opened',
      source: 'areas',
      type: 'fill',
      filter: ['==', 'level', 3],
      paint: {
        'fill-color': '#17dba3',
        'fill-opacity': ['case', ['boolean', ['feature-state', 'opened'], false], 0.32, 0],
        'fill-outline-color': '#15ba89',
      },
    },
    ...['place', 'transportation_name'].map((source, i): LayerSpecification => ({
      id: 'names' + i,
      source: 'world',
      'source-layer': source,
      type: 'symbol',
      minzoom: i ? 13 : 10.8,
      layout: {
        'text-field': ['coalesce', ['get', 'name:fi'], ['get', 'name']],
        'text-font': ['Noto Sans Regular'],
        'text-size': i ? 12 : 14,
        'symbol-placement': i ? 'line' : 'point',
      },
      paint: { 'text-color': text, 'text-halo-color': land, 'text-halo-width': 1.5 },
    })),
    {
      id: 'pins',
      type: 'circle',
      source: 'places',
      paint: {
        'circle-radius': ['case', ['has', 'point_count'], 16, ['has', 'visit'], 12, 8],
        'circle-color': [
          'case',
          ['has', 'point_count'],
          '#1c2a42',
          ['has', 'visit'],
          ['to-color', ['get', 'color']],
          ['match', ['get', 'kind'], 'park', '#009d7d', 'beach', '#2486d9', 'fun', '#855ada', '#ef5a39'],
        ],
        'circle-stroke-color': ['case', ['==', ['get', 'visit'], 'nobody'], '#596881', 'white'],
        'circle-stroke-width': 2.5,
      },
    },
    {
      id: 'visit-icons',
      type: 'symbol',
      source: 'places',
      filter: ['in', 'visit', 'mine', 'friend', 'both'],
      layout: {
        'icon-image': ['concat', 'visit-', ['get', 'visit']],
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
      },
    },
    {
      id: 'numbers',
      type: 'symbol',
      source: 'places',
      filter: ['has', 'point_count'],
      layout: {
        'text-field': ['to-string', ['get', 'point_count']],
        'text-font': ['Noto Sans Bold'],
        'text-size': 13,
        'text-allow-overlap': true,
      },
      paint: { 'text-color': '#ffffff' },
    },
  ]
  return {
    version: 8,
    glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
    sources: {
      world: { type: 'vector', url: 'https://tiles.openfreemap.org/planet' },
      areas: {
        type: 'geojson',
        data: areas,
        promoteId: 'id',
        tolerance: 0.6,
      },
      places: {
        type: 'geojson',
        data: points([]),
        cluster: true,
        clusterRadius: 40,
        clusterMaxZoom: 16,
      },
    },
    layers,
  }
}

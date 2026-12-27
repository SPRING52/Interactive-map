import type { Map as GLMap } from 'maplibre-gl'
import type { Areas, Area, Shape } from './model'

// Use the same geometry for pointer movement, clicks and taps. A child of the
// current view wins over its ancestors, even at a skipped level or in Kauniainen.
export function areaAt(
  hits: Pick<Area, 'id' | 'level' | 'section'>[],
  selected: Shape | undefined,
  children: Shape[],
) {
  const child = hits.find((hit) => children.some((f) => f.properties.id === hit.id))
  if (child) return child.id
  const city = hits.find((hit) => hit.level === 0)
  if (city && city.section !== selected?.properties.section) return '0-' + city.section
}

type Highlight = { selected?: boolean; interior?: boolean; opened?: boolean }

// A style reload creates a new source, so its paint state starts empty.
export function areaPainter(map: Pick<GLMap, 'setFeatureState' | 'removeFeatureState'>, areas: Areas) {
  let previous = new Map<string, Highlight>()
  return (
    selected: string | undefined,
    children: Shape[],
    overview: boolean,
    opened?: string,
    visited?: ReadonlySet<string>,
  ) => {
    const next = new Map<string, Highlight>()
    function mark(id: string, key: keyof Highlight) {
      next.set(id, { ...next.get(id), [key]: true })
    }
    if (selected) mark(selected, 'selected')
    if (opened) mark(opened, 'opened')
    visited?.forEach((id) => mark(id, 'opened'))
    if (!overview) {
      for (const f of children) mark(f.properties.id, 'interior')
    } else if (selected) {
      for (const { properties } of areas.features) {
        if (properties.parent === selected) mark(properties.id, 'interior')
      }
    }
    for (const id of previous.keys()) {
      if (!next.has(id)) map.removeFeatureState({ source: 'areas', id })
    }
    for (const [id, state] of next) {
      const old = previous.get(id)
      if (!old) map.setFeatureState({ source: 'areas', id }, state)
      else if (
        old.interior !== state.interior ||
        old.selected !== state.selected ||
        old.opened !== state.opened
      ) {
        // MapLibre merges updates, so clear the flags that no longer apply.
        map.setFeatureState(
          { source: 'areas', id },
          { selected: false, interior: false, opened: false, ...state },
        )
      }
    }
    previous = next
  }
}

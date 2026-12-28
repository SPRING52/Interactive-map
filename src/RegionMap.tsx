import { useEffect, useRef, useState } from 'react'
import { Map as GLMap, Marker, setWorkerUrl, type GeoJSONSource } from 'maplibre-gl'
import worker from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import { Compass, Layers, Minus, Plus, Scan } from 'lucide-react'
import { cities, type Area, type Data, type Place, type Shape, type View, type XY } from './model'
import { points, style } from './style'
import { areaAt, areaPainter, districtId, navigationLevel } from './mapAreas'
import { visitIcon } from './visitIcon'
import type { summarize } from './marks'
import { copy, type Lang } from './i18n'

setWorkerUrl(worker)
type Props = {
  data: Data
  dark: boolean
  lang: Lang
  selected?: Shape
  place?: Place
  preview: boolean
  summary?: ReturnType<typeof summarize>
  friendName?: string
  places: Place[]
  childrenAreas: Shape[]
  hover?: string
  home: number
  overview: boolean
  hidden: boolean
  navigate: (view: View) => void
  setHover: (id?: string) => void
}
const duration = () => (matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 620)

// Keep the district button clear of the clusters at the current zoom.
function placeDistrictLabel(map: GLMap, marker: Marker) {
  if (!map.getLayer('pins')) return
  const label = marker.getElement()
  const { x, y } = map.project(marker.getLngLat())
  const w = label.offsetWidth / 2,
    h = label.offsetHeight / 2
  const { clientWidth, clientHeight } = map.getContainer()
  for (const gap of [24, 46, 68]) {
    for (const [dx, dy] of [
      [0, -h - gap],
      [-w - gap, 0],
      [w + gap, 0],
      [0, h + gap],
    ]) {
      const left = x + dx - w,
        top = y + dy - h
      const right = x + dx + w,
        bottom = y + dy + h
      if (left < 6 || top < 64 || right > clientWidth - 6 || bottom > clientHeight - 24) continue
      if (
        map.queryRenderedFeatures(
          [
            [left - 3, top - 3],
            [right + 3, bottom + 3],
          ],
          { layers: ['pins'] },
        ).length
      )
        continue
      label.style.visibility = ''
      const covered = map.queryRenderedFeatures([x, y], { layers: ['pins'] }).length > 0
      label.style.setProperty('--leader', (covered ? gap - 17 : gap) + 'px')
      label.dataset.side = dx < 0 ? 'left' : dx > 0 ? 'right' : dy < 0 ? 'above' : 'below'
      marker.setOffset([dx, dy])
      return
    }
  }
  label.style.visibility = 'hidden'
}

function frame(map: GLMap, p: Props, animate: boolean) {
  const panel = document.querySelector<HTMLElement>('.panel')!
  const rect = panel.getBoundingClientRect()
  const mobile = matchMedia('(max-width: 760px)').matches
  const padding = mobile
    ? {
        top: 72,
        bottom: p.hidden ? 38 : Math.min(innerHeight - 140, innerHeight - rect.y + 34),
        left: 24,
        right: 36,
      }
    : { top: 72, bottom: 46, left: Math.round(rect.right) + 32, right: 86 }
  const time = animate ? duration() : 0
  map.stop()
  if (p.place && !p.preview) {
    map.easeTo({
      center: p.place.xy,
      zoom: 15.5,
      offset: [(padding.left - padding.right) / 2, (padding.top - padding.bottom) / 2],
      duration: time,
      pitch: 0,
      bearing: 0,
    })
    return
  }
  let box: [number, number, number, number] = [24.49, 59.895, 25.26, 60.405]
  if (p.selected?.bbox) {
    box = p.selected.bbox.slice() as typeof box
  }
  const camera = map.cameraForBounds(box, { padding, maxZoom: 16, bearing: 0 })
  if (camera) {
    const node = map.getContainer()
    delete node.dataset.fitted
    const check = () => {
      const a = map.project([box[0], box[3]])
      const b = map.project([box[2], box[1]])
      node.dataset.fitted = String(
        a.x >= padding.left - 2 &&
          a.y >= padding.top - 2 &&
          b.x <= node.clientWidth - padding.right + 2 &&
          b.y <= node.clientHeight - padding.bottom + 2,
      )
    }
    map.easeTo({
      ...camera,
      padding: { left: 0, right: 0, bottom: 0, top: 0 },
      duration: time,
      pitch: 0,
      bearing: 0,
    })
    if (map.isMoving()) map.once('moveend', check)
    else check()
  }
}

export function RegionMap(props: Props) {
  const container = useRef<HTMLDivElement>(null)
  const latest = useRef(props)
  latest.current = props
  const [map, setMap] = useState<GLMap>()
  const [version, setVersion] = useState(0)
  const paint = useRef<ReturnType<typeof areaPainter> | undefined>(undefined)
  const [problem, setProblem] = useState<'webgl' | 'offline'>()
  const t = copy[props.lang]

  useEffect(() => {
    let instance: GLMap
    try {
      instance = new GLMap({
        container: container.current!,
        style: style(props.data.areas, props.dark),
        center: [24.9, 60.235],
        zoom: 9,
        minZoom: 6,
        maxZoom: 19,
        attributionControl: false,
        maxPitch: 60,
        renderWorldCopies: false,
        locale: { 'Map.Title': t.map },
      })
    } catch {
      setProblem('webgl')
      return
    }
    frame(instance, latest.current, false)
    instance.on('style.load', () => {
      paint.current = areaPainter(instance, latest.current.data.areas)
      setVersion((x) => x + 1)
    })
    instance.once('idle', () => performance.mark('region-ready'))
    let frames = 0
    instance.on('movestart', () => {
      frames = 0
    })
    instance.on('render', () => {
      if (instance.isMoving()) frames++
    })
    instance.on('moveend', () => {
      const { dataset } = instance.getContainer()
      dataset.pitch = String(Math.round(instance.getPitch()))
      dataset.frames = String(frames)
    })
    instance.on('error', (e) => {
      console.warn(e.error.message)
      if (/openfreemap|fetch|network/i.test(e.error.message)) setProblem('offline')
    })
    instance.on('sourcedata', (e) => {
      if (e.sourceId === 'world' && e.isSourceLoaded && e.tile) setProblem(undefined)
    })
    instance.on('mousemove', (e) => {
      const p = latest.current
      if (!instance.getLayer('districts')) return
      if ((e.originalEvent.target as HTMLElement).closest('.maplibregl-marker')) return
      const hit = instance.queryRenderedFeatures(e.point, { layers: ['pins', 'districts'] })
      const hover = areaAt(
        hit.filter((f) => f.layer.id === 'districts').map((f) => f.properties as Area),
        p.selected,
        p.childrenAreas,
      )
      instance.getCanvas().style.cursor =
        hover || hit.some((f) => f.layer.id === 'pins') ? 'pointer' : ''
      if (hover !== p.hover) p.setHover(hover)
    })
    const leaveMap = () => latest.current.setHover()
    instance.getContainer().addEventListener('mouseleave', leaveMap)
    instance.on('click', async (e) => {
      if (!instance.getLayer('districts')) return
      if ((e.originalEvent.target as HTMLElement).closest('.maplibregl-marker')) return
      const p = latest.current
      const { x, y } = e.point
      const pin = instance.queryRenderedFeatures(
        [
          [x - 6, y - 6],
          [x + 6, y + 6],
        ],
        { layers: ['pins'] },
      )[0]
      if (pin && pin.geometry.type === 'Point') {
        const source = instance.getSource<GeoJSONSource>('places')!
        const first = pin.properties.cluster
          ? (await source.getClusterLeaves(pin.properties.cluster_id, 1, 0))[0]?.properties?.id
          : pin.properties.id
        if (latest.current.places !== p.places) return
        const point = p.places.find((q) => q.id === first)
        const together = p.places.filter(
          (q) => point && q.xy[0] === point.xy[0] && q.xy[1] === point.xy[1],
        )
        if (
          together.length > 1 &&
          (!pin.properties.cluster || together.length === pin.properties.point_count)
        ) {
          p.navigate({ group: together.map((q) => q.id), area: together[0].area })
          return
        }
        if (pin.properties.cluster) {
          const zoom = await source.getClusterExpansionZoom(pin.properties.cluster_id)
          instance.easeTo({ center: pin.geometry.coordinates as XY, zoom, duration: duration() })
        } else p.navigate({ place: pin.properties.id })
        return
      }
      const hit = instance.queryRenderedFeatures(e.point, { layers: ['districts'] })
      const area = areaAt(
        hit.map((f) => f.properties as Area),
        p.selected,
        p.childrenAreas,
      )
      if (area) p.navigate({ area })
    })
    const resize = () => {
      instance.resize()
      frame(instance, latest.current, false)
    }
    window.addEventListener('resize', resize)
    setMap(instance)
    return () => {
      window.removeEventListener('resize', resize)
      instance.getContainer().removeEventListener('mouseleave', leaveMap)
      instance.remove()
    }
  }, [])

  const currentTheme = useRef(props.dark)
  useEffect(() => {
    if (!map || props.dark === currentTheme.current) return
    currentTheme.current = props.dark
    map.setStyle(style(props.data.areas, props.dark), { diff: false })
  }, [map, props.dark])
  useEffect(() => {
    if (!map || !version || !map.getLayer('peers')) return
    const level = props.selected && navigationLevel(props.selected.properties)
    map.setFilter('peers', ['==', 'level', level || -1])
  }, [map, version, props.selected])
  useEffect(() => {
    if (!map || !version || !map.getLayer('cities')) return
    paint.current?.(
      props.overview ? props.hover : props.selected?.properties.id,
      props.childrenAreas,
      props.overview,
      props.preview && !props.summary ? props.place?.area : undefined,
      props.summary?.opened,
      props.hover,
    )
  }, [
    map,
    version,
    props.hover,
    props.selected,
    props.place,
    props.preview,
    props.overview,
    props.childrenAreas,
    props.summary,
  ])
  useEffect(() => {
    if (!map || !version || !props.summary || !map.getSource('places')) return
    for (const state of ['mine', 'friend', 'both'] as const) {
      const canvas = visitIcon(state, props.friendName)
      const image = canvas.getContext('2d')!.getImageData(0, 0, 48, 48)
      const name = 'visit-' + state
      if (map.hasImage(name)) map.updateImage(name, image)
      else map.addImage(name, image, { pixelRatio: 2 })
    }
  }, [map, version, props.friendName, !!props.summary])
  useEffect(() => {
    if (!map || !version) return
    const source = map.getSource<GeoJSONSource>('places')
    if (!source) return
    const entries = props.overview || props.place ? [] : props.places
    const container = map.getContainer()
    let active = true
    container.setAttribute('aria-busy', 'true')
    delete container.dataset.pinCount
    void source
      .setData(points(entries, props.summary?.byPlace))
      .then(() => {
        if (!active) return
        const ready = () => {
          if (!active) return
          container.dataset.pinCount = String(entries.length)
          container.setAttribute('aria-busy', 'false')
        }
        if (map.loaded() && !map.isMoving()) ready()
        else map.once('idle', ready)
      })
      .catch(() => {
        if (active) setProblem('offline')
      })
    return () => {
      active = false
    }
  }, [map, version, props.overview, props.places, props.place, props.summary])
  useEffect(() => {
    if (!map) return
    const id = requestAnimationFrame(() => frame(map, latest.current, true))
    return () => cancelAnimationFrame(id)
  }, [map, props.selected, props.place, props.home, props.preview, props.hidden])
  const selectedMark = props.place && props.summary?.byPlace.get(props.place.id)
  useEffect(() => {
    if (!map || props.selected?.properties.id !== '0-049') return
    const label = document.createElement('button')
    label.className = 'district-pin'
    label.dataset.side = 'above'
    label.textContent = 'Kauniainen'
    label.onmouseenter = label.onfocus = () => latest.current.setHover(districtId)
    label.onmouseleave = label.onblur = () => latest.current.setHover()
    label.onclick = () => latest.current.navigate({ area: districtId })
    const marker = new Marker({ element: label, offset: [0, -40] })
      .setLngLat([24.711, 60.215])
      .addTo(map)
    const position = () => placeDistrictLabel(map, marker)
    map.on('idle', position)
    return () => {
      map.off('idle', position)
      marker.remove()
    }
  }, [map, props.selected])
  useEffect(() => {
    if (!map) return
    if (props.place) {
      const el = document.createElement('div')
      el.className = 'selected-pin'
      if (selectedMark) {
        el.dataset.visit = selectedMark.state
        el.style.setProperty('--pin', selectedMark.color)
        el.append(visitIcon(selectedMark.state, props.friendName))
      }
      const pin = new Marker({ element: el, anchor: 'bottom' }).setLngLat(props.place.xy).addTo(map)
      return () => {
        pin.remove()
      }
    }
    if (!props.overview) return
    const marks = cities.map((c) => {
      const el = document.createElement('button')
      el.className = 'city-pin city-' + c.code
      el.style.setProperty('--city', c.color)
      el.textContent = c.name
      el.onmouseenter = () => latest.current.setHover('0-' + c.code)
      el.onclick = () => latest.current.navigate({ area: '0-' + c.code })
      return new Marker({ element: el, anchor: 'bottom' }).setLngLat(c.xy).addTo(map)
    })
    return () => marks.forEach((m) => m.remove())
  }, [map, props.overview, props.place, selectedMark?.state, selectedMark?.color, props.friendName])

  return (
    <>
      <div className="map" ref={container} aria-label={t.map} />
      {problem && (
        <div className="problem" role="status">
          {t[problem]}
        </div>
      )}
      {map && (
        <div className="controls">
          <button title={t.region} onClick={() => props.navigate({})}>
            <Scan />
          </button>
          <button
            title={t.north}
            onClick={() => map.easeTo({ bearing: 0, pitch: 0, duration: duration() })}
          >
            <Compass />
          </button>
          <button
            title={t.tilt}
            onClick={() => map.easeTo({ pitch: map.getPitch() > 15 ? 0 : 47, duration: duration() })}
          >
            <Layers />
          </button>
          <div className="zoom">
            <button title={t.zoomIn} onClick={() => map.zoomIn({ duration: duration() / 2 })}>
              <Plus />
            </button>
            <button title={t.zoomOut} onClick={() => map.zoomOut({ duration: duration() / 2 })}>
              <Minus />
            </button>
          </div>
        </div>
      )}
    </>
  )
}

import { useEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  ArrowLeft,
  ChevronRight,
  ChevronUp,
  ChevronDown,
  Shuffle,
  SlidersHorizontal,
  Search,
  Sun,
  Moon,
  MapPin,
  TreePine,
  Waves,
  Landmark,
  FerrisWheel,
  Coffee,
  Binoculars,
  ShoppingBag,
  Castle,
  KeyRound,
  Camera,
  Star,
  MapPinPlus,
  Pencil,
  X,
  ExternalLink,
  Eye,
  EyeOff,
  Info,
  List,
  PanelLeftClose,
  PanelLeftOpen,
  PanelBottomClose,
  PanelBottomOpen,
} from 'lucide-react'
import '@fontsource-variable/manrope'
import '@fontsource-variable/unbounded'
import 'maplibre-gl/dist/maplibre-gl.css'
import './ui.css'
import { RegionMap } from './RegionMap'
import { Brand, Skyline, Version } from './Art'
import {
  cities,
  locate,
  hierarchy,
  matches,
  normalized,
  placeAreaLabel,
  type Data,
  type View,
  type Kind,
} from './model'
import { PlaceInfo } from './PlaceInfo'
import { TeamPhotos } from './TeamPhotos'
import { MarkFilters, PlaceMarks, VisitBadge } from './PlaceMarks'
import { acceptsMark, type MarkFilter } from './marks'
import { useMarks } from './useMarks'
import { useWalks } from './useWalks'
import { useSheet } from './useSheet'
import { StartWalk, WalkBell, WalkPanel } from './WalkPanel'
import { useCommunity, type Picking, type TeamPlace } from './community'
import { PlaceEditor, symbols } from './PlaceEditor'
import { TeamGate, ProfileMenu } from './team'
import { copy, amount, type Lang } from './i18n'

const icons = {
  park: TreePine,
  beach: Waves,
  sight: Landmark,
  fun: FerrisWheel,
  food: Coffee,
  view: Binoculars,
  shop: ShoppingBag,
  abandoned: Castle,
  secret: KeyRound,
  photo: Camera,
  custom: Star,
}
const savedTheme = localStorage.getItem('theme')
const prefersDark = matchMedia('(prefers-color-scheme: dark)').matches
const savedLang = localStorage.getItem('lang')
const language: Lang = savedLang === 'don' || savedLang === 'uk' ? savedLang : 'ru'

function MapSession({ data }: { data: Data }) {
  const [lang, setLang] = useState<Lang>(language)
  useEffect(() => {
    document.documentElement.lang = lang === 'don' ? 'uk' : lang
    localStorage.setItem('lang', lang)
  }, [lang])
  return (
    <TeamGate lang={lang}>
      <App data={data} lang={lang} setLang={setLang} />
    </TeamGate>
  )
}

function App({ data: base, lang, setLang }: { data: Data; lang: Lang; setLang: (lang: Lang) => void }) {
  const source = useCommunity(base)
  const { data } = source
  const [editor, setEditor] = useState<{ initial?: TeamPlace }>()
  const [picking, pick] = useState<Picking>()
  const [dark, setDark] = useState(savedTheme ? savedTheme === 'dark' : prefersDark)
  const [history, setHistory] = useState<View[]>([{}])
  const [hover, setHover] = useState<string>()
  const [query, search] = useState('')
  const [kinds, setKinds] = useState<Kind[]>([])
  const [markFilter, setMarkFilter] = useState<MarkFilter | ''>('')
  const marks = useMarks(data.places)
  const walks = useWalks(marks?.load)
  const summary = marks?.summary
  const [filters, setFilters] = useState(false)
  const [list, setList] = useState(false)
  const [preview, setPreview] = useState(false)
  const [expanded, expand] = useState(false)
  const [hidden, hide] = useState(false)
  const [home, setHome] = useState(0)
  const dialog = useRef<HTMLDialogElement>(null)
  const scroll = useRef<HTMLDivElement>(null)
  const t = copy[lang]
  const tree = useMemo(() => hierarchy(data), [data])
  const current = history.at(-1)!
  const place = data.places.find((p) => p.id === current.place)
  useEffect(() => {
    if (current.place && !place && !editor) navigate({})
  }, [current.place, place, editor])
  const key = current.area ?? place?.area
  const selected = tree.shapes.get(key ?? '')
  const path = tree.path(key)
  const childrenAreas = useMemo(
    () =>
      tree
        .below(key)
        .slice()
        .sort((a, b) => a.properties.name.localeCompare(b.properties.name, 'fi')),
    [tree, key],
  )
  const places = useMemo(
    () =>
      data.places
        .filter(
          (p) =>
            (!current.group || current.group.includes(p.id)) &&
            tree.contains(key, p) &&
            (!kinds.length || kinds.includes(p.kind)) &&
            acceptsMark(summary?.byPlace.get(p.id), markFilter) &&
            matches(p, query),
        )
        .sort((a, b) => a.name.localeCompare(b.name, 'fi')),
    [data, query, key, kinds, tree, current.group, summary, markFilter],
  )
  const overview = !key && !current.group && !query && !list && !kinds.length && !markFilter
  const showAreas =
    !!key &&
    !current.group &&
    !query &&
    !list &&
    !kinds.length &&
    !markFilter &&
    childrenAreas.length > 0

  function clear() {
    search('')
    setKinds([])
    setMarkFilter('')
    setFilters(false)
    setList(false)
  }
  function resetView() {
    setHover(undefined)
    setPreview(false)
    expand(false)
    scroll.current?.scrollTo(0, 0)
  }
  function navigate(view: View) {
    resetView()
    if (view.place || view.group) hide(false)
    if (view.group) {
      setHistory((h) => [...h, view])
      expand(true)
      return
    }
    if (!view.area && !view.place) {
      setHistory([{}])
      clear()
      setHome((x) => x + 1)
      return
    }
    if (view.area) {
      search('')
      setList(false)
      setFilters(false)
      // Rebuild the trail when jumping sideways or using a breadcrumb.
      // Back always goes up one visible level, even after crossing cities.
      const trail: View[] = tree.path(view.area).map(({ id }) => ({ area: id }))
      // The last two official levels can share a single visible breadcrumb.
      // Keep the exact hit level for the next sideways move.
      if (trail.length) trail[trail.length - 1] = view
      setHistory([{}, ...trail])
      return
    }
    setHistory((h) => [...h, view])
  }
  function back() {
    resetView()
    if (!place && !current.group && (query || kinds.length || list || markFilter)) {
      clear()
      return
    }
    setHistory((h) => (h.length > 1 ? h.slice(0, -1) : h))
  }
  useEffect(() => {
    const escape = (e: KeyboardEvent) => {
      if (editor) {
        if (e.key === 'Escape' && picking) pick(undefined)
        return
      }
      if (e.key === 'Escape' && !document.querySelector('dialog[open]')) hidden ? hide(false) : back()
    }
    window.addEventListener('keydown', escape)
    return () => window.removeEventListener('keydown', escape)
  })
  const sheet = useSheet(hidden || !!picking, expanded, (nextHidden, nextExpanded) => {
    hide(nextHidden)
    expand(nextExpanded)
  })
  return (
    <main
      className={dark ? 'dark' : ''}
      data-expanded={expanded}
      data-hidden={hidden || !!picking}
      data-picking={!!picking}
    >
      <RegionMap
        {...{
          data,
          dark,
          lang,
          selected,
          place,
          preview,
          summary,
          friendName: marks?.friend?.nickname,
          places,
          hover,
          home,
          navigate,
          setHover,
          overview,
          walking: !!walks?.active,
          hidden: hidden || !!picking,
          picking,
          onPick: (xy: [number, number]) =>
            pick((prev) => prev && { ...prev, point: xy, error: !locate(data.areas, xy) }),
        }}
        childrenAreas={key && !place ? childrenAreas : []}
      />
      {editor && (
        <PlaceEditor
          source={source}
          initial={editor.initial}
          lang={lang}
          kinds={Object.keys(icons) as Kind[]}
          picking={picking}
          pick={pick}
          close={(id) => {
            setEditor(undefined)
            pick(undefined)
            if (id) {
              clear()
              resetView()
              hide(false)
              setHistory([{}, { place: id }])
            }
          }}
        />
      )}
      <div className="top">
        <Brand />
        <div className="settings">
          <ProfileMenu lang={lang} openWalks={walks?.show} />
          {walks && <WalkBell lang={lang} state={walks} />}
          <button
            title={hidden ? t.show : t.hide}
            aria-expanded={!hidden}
            aria-controls="sidebar"
            onClick={() => {
              hide(!hidden)
              expand(false)
            }}
          >
            {hidden ? <PanelLeftOpen className="wide" /> : <PanelLeftClose className="wide" />}
            {hidden ? <PanelBottomOpen className="narrow" /> : <PanelBottomClose className="narrow" />}
          </button>
          <label className="language">
            {lang === 'ru' ? 'RU' : lang === 'uk' ? 'UA' : 'ДБ'}
            <ChevronDown />
            <select
              aria-label={t.languages}
              value={lang}
              onChange={(e) => setLang(e.target.value as Lang)}
            >
              <option value="ru">Русский</option>
              <option value="uk">Українська</option>
              <option value="don">Донбаська</option>
            </select>
          </label>
          <button
            title={t.theme}
            onClick={() => {
              localStorage.setItem('theme', dark ? 'light' : 'dark')
              setDark(!dark)
            }}
          >
            {dark ? <Sun /> : <Moon />}
          </button>
        </div>
      </div>
      {walks && !picking && (
        <WalkPanel
          lang={lang}
          state={walks}
          marks={summary?.byPlace}
          places={[...data.places, ...source.rows.filter((r) => r.archived)]}
        />
      )}
      {hidden && !picking && (
        <button
          className="handle reveal"
          title={t.panel}
          aria-controls="sidebar"
          aria-expanded={false}
          {...sheet.grip}
          onClick={sheet.toggle}
        >
          <span />
        </button>
      )}
      <section
        ref={sheet.panel}
        id="sidebar"
        className="panel"
        hidden={hidden || !!picking}
        aria-label={t.map}
      >
        <button
          className="handle"
          title={t.panel}
          aria-expanded={expanded}
          {...sheet.grip}
          onClick={sheet.toggle}
        >
          <span />
          {expanded ? <ChevronDown /> : <ChevronUp />}
        </button>
        {source.error && (
          <div role="alert" className="mark-warning">
            {t.placeError}
            <button onClick={() => void source.load()}>{t.retry}</button>
          </div>
        )}
        {marks?.loadError && (
          <div role="alert" className="mark-warning">
            {t.markError}
            <button onClick={() => void marks.load()}>{t.retry}</button>
          </div>
        )}
        {!place && !current.group && (
          <>
            <div className="searchbox">
              <Search size={19} />
              <input
                type="search"
                aria-label={t.find}
                placeholder={t.find}
                value={query}
                onFocus={() => expand(true)}
                onChange={(e) => {
                  search(e.target.value)
                  scroll.current?.scrollTo(0, 0)
                }}
              />
              {query && (
                <button title={t.clear} onClick={() => search('')}>
                  <X />
                </button>
              )}
              <button
                className={filters || kinds.length || markFilter ? 'active' : ''}
                aria-expanded={filters}
                title={t.filters}
                onClick={() => {
                  setFilters(!filters)
                  expand(true)
                }}
              >
                <SlidersHorizontal />
              </button>
            </div>
            {marks && (filters || markFilter) && (
              <MarkFilters
                lang={lang}
                filter={markFilter}
                setFilter={(value) => {
                  setMarkFilter(value)
                  scroll.current?.scrollTo(0, 0)
                }}
              />
            )}
            {filters && (
              <div className="chips">
                {(Object.keys(icons) as Kind[]).map((k) => (
                  <button
                    key={k}
                    aria-pressed={kinds.includes(k)}
                    onClick={() =>
                      setKinds(kinds.includes(k) ? kinds.filter((x) => x !== k) : [...kinds, k])
                    }
                  >
                    {t[k]}
                  </button>
                ))}
                {!!kinds.length && <button onClick={() => setKinds([])}>{t.all}</button>}
              </div>
            )}
          </>
        )}
        <div className="heading">
          {!overview && (
            <button title={t.back} onClick={back}>
              <ArrowLeft />
            </button>
          )}
          <h1 {...sheet.grip}>
            {place ? place.name : overview ? t.select : (selected?.properties.name ?? t.result)}
          </h1>
          {marks && !place && !current.group && (
            <button
              className="add-place"
              title={t.addPlace}
              disabled={!source.ready || source.error}
              onClick={() => setEditor({})}
            >
              <MapPinPlus />
            </button>
          )}
          {!place && !current.group && (
            <button
              title={t.list}
              className={list ? 'active' : ''}
              aria-pressed={list}
              onClick={() => {
                setList(!list)
                expand(true)
              }}
            >
              <List />
            </button>
          )}
        </div>
        {path.length > 0 && (
          <nav>
            <button onClick={() => navigate({})}>{t.region}</button>
            {path.slice(0, place ? path.length : -1).map((a) => (
              <button key={a.id} onClick={() => navigate({ area: a.id })}>
                <ChevronRight size={13} />
                {a.name}
              </button>
            ))}
          </nav>
        )}
        {overview && summary && (
          <div className="team-progress" role="status">
            <span>
              {t.progress}{' '}
              <b>
                {summary.count}/{data.places.length}
              </b>
            </span>
            <span>
              {t.opened} <b>{summary.opened.size}</b>
            </span>
          </div>
        )}
        <div ref={scroll} className={'rows' + (overview ? ' cities' : '')}>
          {overview ? (
            cities.map((c) => {
              const id = '0-' + c.code
              return (
                <button
                  key={id}
                  className={'row city ' + (hover === id ? 'highlight' : '')}
                  style={{ '--city': c.color } as React.CSSProperties}
                  onMouseEnter={() => setHover(id)}
                  onMouseLeave={() => setHover(undefined)}
                  onFocus={() => setHover(id)}
                  onBlur={() => setHover(undefined)}
                  onClick={() => navigate({ area: id })}
                >
                  <Skyline city={c.code} />
                  <span>
                    {c.name}
                    <small>{amount(places.filter((p) => p.city === c.code).length, lang)}</small>
                  </span>
                  <ChevronRight />
                </button>
              )
            })
          ) : place ? (
            <div className="detail">
              {marks && <PlaceMarks marks={marks} lang={lang} place={place} walks={walks} />}
              {marks && <TeamPhotos key={'gallery-' + place.id} place={place} lang={lang} />}
              {place.owner && (
                <div className="community-label">
                  {place.category || t[place.kind]} · {t.yourPlaces}
                  {place.owner === source.me && (
                    <button
                      className="edit-place"
                      onClick={() => setEditor({ initial: source.rows.find((r) => r.id === place.id) })}
                    >
                      <Pencil />
                      {t.editPlace}
                    </button>
                  )}
                </div>
              )}
              <PlaceInfo
                key={place.id}
                place={place}
                lang={lang}
                district={selected?.properties.name ?? ''}
              />
              <button
                className="demo"
                aria-pressed={preview}
                onClick={() => {
                  setPreview(!preview)
                  expand(false)
                }}
              >
                {preview ? <EyeOff /> : <Eye />}
                {marks ? (preview ? t.closeDistrict : t.district) : preview ? t.original : t.preview}
              </button>
              {!marks && <small>{t.notice}</small>}
            </div>
          ) : (
            <>
              {showAreas && <h2>{t.areas}</h2>}
              {showAreas &&
                childrenAreas.map(({ properties: a }) => (
                  <button
                    key={a.id}
                    className={'row ' + (hover === a.id ? 'highlight' : '')}
                    onMouseEnter={() => setHover(a.id)}
                    onMouseLeave={() => setHover(undefined)}
                    onClick={() => navigate({ area: a.id })}
                  >
                    <MapPin />
                    <span>
                      {a.name}
                      <small>{amount(places.filter((p) => tree.contains(a.id, p)).length, lang)}</small>
                    </span>
                    <ChevronRight />
                  </button>
                ))}
              {query &&
                childrenAreas
                  .filter((a) =>
                    normalized(
                      [a.properties.name, a.properties.sv, a.properties.originalName].join(' '),
                    ).includes(normalized(query)),
                  )
                  .map(({ properties: a }) => (
                    <button key={a.id} className="row" onClick={() => navigate({ area: a.id })}>
                      <MapPin />
                      <span>{a.name}</span>
                      <ChevronRight />
                    </button>
                  ))}
              <h2>{amount(places.length, lang)}</h2>
              {places.map((p) => {
                const Icon = p.symbol ? symbols[p.symbol as keyof typeof symbols] : icons[p.kind]
                const info = summary?.byPlace.get(p.id)
                const area = tree.shapes.get(p.area)?.properties
                return (
                  <button key={p.id} className="row" onClick={() => navigate({ place: p.id })}>
                    <Icon className={p.kind} />
                    <span>
                      {p.name}
                      <small>
                        {p.category && p.category + ' · '}
                        {cities.find((c) => c.code === p.city)?.name} · {area && placeAreaLabel(area)}
                      </small>
                    </span>
                    {info ? (
                      <VisitBadge info={info} lang={lang} friend={marks?.friend?.nickname} />
                    ) : (
                      <ChevronRight />
                    )}
                  </button>
                )
              })}
              {!places.length && (
                <div className="empty">
                  {t.empty}
                  {(query || kinds.length > 0 || markFilter) && (
                    <button onClick={clear}>{t.reset}</button>
                  )}
                </div>
              )}
            </>
          )}
        </div>
        {!place && walks && <StartWalk state={walks} lang={lang} />}
        {place ? (
          <a
            className="primary"
            target="_blank"
            rel="noreferrer"
            href={
              'https://www.google.com/maps/dir/?api=1&destination=' +
              place.xy[1] +
              ',' +
              place.xy[0] +
              '&travelmode=walking'
            }
          >
            {t.go}
            <ExternalLink />
          </a>
        ) : (
          <button
            className="primary"
            disabled={!places.length}
            onClick={() => navigate({ place: places[Math.floor(Math.random() * places.length)].id })}
          >
            <Shuffle />
            {t.random}
          </button>
        )}
      </section>
      <aside className="credits">
        <Version />
        <a target="_blank" rel="noreferrer" href="https://openfreemap.org/">
          OpenFreeMap
        </a>
        <a target="_blank" rel="noreferrer" href="https://openmaptiles.org/">
          © OpenMapTiles
        </a>
        <a target="_blank" rel="noreferrer" href="https://www.openstreetmap.org/copyright">
          © OpenStreetMap
        </a>
        <button title={t.credits} onClick={() => dialog.current?.showModal()}>
          <Info size={15} />
          <span>{t.credits}</span>
        </button>
      </aside>
      <dialog ref={dialog}>
        <button className="close" title={t.close} onClick={() => dialog.current?.close()}>
          <X />
        </button>
        <h1>{t.credits}</h1>
        <p>
          <a href="https://kartta.hel.fi/avoindata/dokumentit/Seutukartta_aineistokuvaus.pdf">
            Seutukartta
          </a>{' '}
          © Helsingin kaupungin kaupunkiympäristö toimialan kaupunkimittauspalvelut, Helsingin seudun
          kunnat ja HSY, 2023.
        </p>
        <p>{t.kauniainenLabels}</p>
        <p>
          <a href="https://servicemap.hel.fi">City of Helsinki Service Map</a>
        </p>
        <p>
          {t.data} · <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>
        </p>
        <p>
          OpenFreeMap · © OpenMapTiles ·{' '}
          <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors (ODbL)</a>
        </p>
      </dialog>
    </main>
  )
}
const root = createRoot(document.getElementById('root')!)
root.render(
  <div className="loading">
    <Brand />
  </div>,
)
Promise.all(
  ['areas', 'places'].map(async (name) => {
    const r = await fetch('/data/' + name + '.json')
    if (!r.ok) throw Error(name)
    return r.json()
  }),
)
  .then(([areas, places]) => root.render(<MapSession data={{ areas, places }} />))
  .catch(() =>
    root.render(
      <div className="loading">
        {copy[language].failed}
        <button onClick={() => location.reload()}>{copy[language].retry}</button>
      </div>,
    ),
  )

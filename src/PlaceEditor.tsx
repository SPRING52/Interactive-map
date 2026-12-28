import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Bike,
  Camera,
  Coffee,
  Heart,
  Star,
  Trees,
  MapPin,
  LocateFixed,
  Archive,
  X,
  Search,
} from 'lucide-react'
import {
  cities,
  matches,
  normalized,
  locate,
  similar,
  placeAreaLabel,
  type Kind,
  type XY,
} from './model'
import { type TeamPlace, type Picking, type useCommunity } from './community'
import { copy, type Lang } from './i18n'

export const symbols = {
  star: Star,
  heart: Heart,
  bike: Bike,
  coffee: Coffee,
  camera: Camera,
  trees: Trees,
}
const symbolNames = {
  ru: ['Звезда', 'Сердце', 'Велосипед', 'Кофе', 'Камера', 'Лес'],
  uk: ['Зірка', 'Серце', 'Велосипед', 'Кава', 'Камера', 'Ліс'],
}

export function PlaceEditor({
  source,
  initial,
  lang,
  kinds,
  picking,
  pick,
  close,
}: {
  source: ReturnType<typeof useCommunity>
  initial?: TeamPlace
  lang: Lang
  kinds: Kind[]
  picking?: Picking
  pick: (p?: Picking) => void
  close: (id?: number) => void
}) {
  const t = copy[lang]
  const dialog = useRef<HTMLDialogElement>(null)
  const [name, setName] = useState(initial?.name ?? '')
  const [description, setDescription] = useState(initial?.description ?? '')
  const [kind, setKind] = useState<Kind>(initial?.kind ?? 'sight')
  const [category, setCategory] = useState(initial?.category ?? '')
  const [symbol, setSymbol] = useState(initial?.symbol || 'star')
  const [point, setPoint] = useState<XY | undefined>(initial ? [initial.lon, initial.lat] : undefined)
  type Address = [string, string, string, number, number]
  const [addresses, setAddresses] = useState<Address[]>([])
  const [indexError, setIndexError] = useState(false)
  useEffect(() => {
    const abort = new AbortController()
    fetch('/data/addresses.json', { signal: abort.signal })
      .then((r) => {
        if (!r.ok) throw Error('addresses')
        return r.json()
      })
      .then(setAddresses)
      .catch(() => {
        if (!abort.signal.aborted) setIndexError(true)
      })
    return () => abort.abort()
  }, [])
  const index = useMemo(
    () =>
      addresses.map(([street, sv, code, x, y]) => {
        const city = cities.find((c) => c.code === code)?.name
        return {
          name: street + ' · ' + city,
          fi: normalized(street),
          sv: normalized(sv),
          key: normalized([street, sv, city].join(' ')),
          xy: [x, y] as XY,
        }
      }),
    [addresses],
  )
  const [query, search] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [waiting, setWaiting] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [archive, setArchive] = useState(false)
  const [token] = useState(() => crypto.randomUUID())
  const { data, rows } = source
  const position = picking ? picking.point : point
  const area = position && locate(data.areas, position)
  const duplicates = point ? similar(data.places, name, point, initial?.id) : []
  const results = query.trim()
    ? data.places.filter((p) => p.id !== initial?.id && matches(p, query)).slice(0, 5)
    : []
  const term = normalized(query)
  const streets =
    term.length < 2
      ? []
      : index
          .filter((a) => a.key.includes(term))
          .sort(
            (a, b) => Number(b.fi === term || b.sv === term) - Number(a.fi === term || a.sv === term),
          )
          .slice(0, 5)
  const outdated = initial && initial.revision !== rows.find((p) => p.id === initial.id)?.revision
  const archived = rows.filter((p) => p.archived && p.owner === source.me)
  const location = area && cities.find((c) => c.code === area.city)?.name + ' · ' + placeAreaLabel(area)
  useEffect(() => {
    const d = dialog.current!
    if (!picking) d.showModal()
    return () => d.close()
  }, [!!picking])
  const mounted = useRef(true)
  useEffect(
    () => () => {
      mounted.current = false
    },
    [],
  )
  function preview(xy: XY) {
    setError('')
    if (!locate(data.areas, xy)) {
      setError(t.outside)
      return
    }
    pick({ origin: xy, point: xy })
  }
  function gps() {
    if (!navigator.geolocation) {
      setError(t.gpsError)
      return
    }
    setWaiting(true)
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        if (!mounted.current) return
        setWaiting(false)
        preview([coords.longitude, coords.latitude])
      },
      () => {
        setWaiting(false)
        setError(t.gpsError)
      },
      { timeout: 10000, maximumAge: 0, enableHighAccuracy: true },
    )
  }
  async function submit(action: 'save' | 'archive' | 'restore', row = initial) {
    if (busy || waiting) return
    if (
      action === 'save' &&
      (!point ||
        !area ||
        !name.trim() ||
        (kind === 'custom' && !category.trim()) ||
        (duplicates.length && !confirm))
    )
      return
    setBusy(true)
    setError('')
    const saved = await source.save(
      action === 'save'
        ? {
            name: name.trim(),
            description: description.trim(),
            lon: point![0],
            lat: point![1],
            kind,
            category: kind === 'custom' ? category.trim() : '',
            symbol: kind === 'custom' ? symbol : '',
          }
        : { archived: action === 'archive' },
      row,
      token,
    )
    setBusy(false)
    if (saved) close(action === 'archive' ? undefined : saved.id)
    else setError(t.saveError)
  }
  return (
    <>
      {picking && (
        <div className="pick-bar">
          <strong>{picking.error ? t.outside : location || t.tapMap}</strong>
          {location && <small>{t.tapMap}</small>}
          <div>
            <button onClick={() => pick()}>{t.cancel}</button>
            <button
              className="primary"
              disabled={!area || picking.error}
              onClick={() => {
                setPoint(picking.point)
                setConfirm(false)
                search('')
                pick()
              }}
            >
              {t.usePoint}
            </button>
          </div>
        </div>
      )}
      <dialog
        className="editor"
        ref={dialog}
        onCancel={(e) => {
          e.preventDefault()
          if (!busy) close()
        }}
        aria-label={initial ? t.editPlace : t.addPlace}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault()
            void submit('save')
          }}
        >
          <header>
            <h1>{initial ? t.editPlace : t.addPlace}</h1>
            <button type="button" disabled={busy} aria-label={t.close} onClick={() => close()}>
              <X />
            </button>
          </header>
          <fieldset disabled={busy || waiting}>
            <small>{t.teamOnly}</small>
            <section>
              <strong>{location || t.where}</strong>
              <div className="pick-tools">
                <button
                  type="button"
                  onClick={() => {
                    setError('')
                    pick({ origin: point, point })
                  }}
                >
                  <MapPin />
                  {t.pick}
                </button>
                <button type="button" onClick={gps}>
                  <LocateFixed />
                  {waiting ? t.gpsWait : t.gps}
                </button>
              </div>
              <label className="lookup">
                <Search size={16} />
                <input
                  type="search"
                  aria-label={t.lookup}
                  placeholder={t.find}
                  value={query}
                  onChange={(e) => search(e.target.value)}
                />
              </label>
              {query.trim() &&
                (results.length
                  ? results.map((p) => (
                      <button type="button" key={p.id} onClick={() => preview(p.xy)}>
                        {p.name}
                      </button>
                    ))
                  : !streets.length && <small>{t.empty}</small>)}
              {indexError && <small>{t.addressError}</small>}
              {!!streets.length && <small>{t.approx}</small>}
              {streets.map((a) => (
                <button type="button" key={a.name} onClick={() => preview(a.xy)}>
                  {a.name}
                </button>
              ))}
            </section>
            <label>
              {t.namePlace}
              <input
                required
                maxLength={90}
                value={name}
                onChange={(e) => {
                  setName(e.target.value)
                  setConfirm(false)
                }}
              />
            </label>
            <label>
              {t.kind}
              <select value={kind} onChange={(e) => setKind(e.target.value as Kind)}>
                {kinds.map((k) => (
                  <option key={k} value={k}>
                    {t[k]}
                  </option>
                ))}
              </select>
            </label>
            {kind === 'custom' && (
              <>
                <label>
                  {t.kindName}
                  <input
                    required
                    maxLength={32}
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                  />
                </label>
                <div className="symbol-options" role="group" aria-label={t.symbol}>
                  {Object.entries(symbols).map(([key, Icon], i) => (
                    <button
                      type="button"
                      key={key}
                      aria-pressed={symbol === key}
                      title={symbolNames[lang === 'ru' ? 'ru' : 'uk'][i]}
                      onClick={() => setSymbol(key)}
                    >
                      <Icon />
                    </button>
                  ))}
                </div>
              </>
            )}
            <label>
              {t.desc}
              <textarea
                maxLength={500}
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </label>
            {!!duplicates.length && (
              <section>
                {t.duplicate}
                {duplicates.slice(0, 3).map((p) => (
                  <small key={p.id}>{p.name}</small>
                ))}
                <label className="confirm">
                  <input
                    type="checkbox"
                    checked={confirm}
                    onChange={(e) => setConfirm(e.target.checked)}
                  />
                  {t.confirmNew}
                </label>
              </section>
            )}
            {(outdated || error) && <div role="alert">{outdated ? t.stale : error}</div>}
            <button
              type="submit"
              className="primary"
              disabled={
                !!outdated ||
                !point ||
                !name.trim() ||
                !!(duplicates.length && !confirm) ||
                (kind === 'custom' && !category.trim())
              }
            >
              {busy ? t.saving : t.save}
            </button>
            {initial &&
              (!archive ? (
                <button type="button" className="archive" onClick={() => setArchive(true)}>
                  <Archive />
                  {t.archive}
                </button>
              ) : (
                <section>
                  {t.archiveHint}
                  <div className="pick-tools">
                    <button type="button" onClick={() => setArchive(false)}>
                      {t.cancel}
                    </button>
                    <button type="button" onClick={() => submit('archive')}>
                      {t.archive}
                    </button>
                  </div>
                </section>
              ))}
            {!initial && !!archived.length && (
              <details>
                <summary>
                  {t.archived} · {archived.length}
                </summary>
                {archived.map((p) => (
                  <button type="button" key={p.id} onClick={() => submit('restore', p)}>
                    {t.restore} · {p.name}
                  </button>
                ))}
              </details>
            )}
          </fieldset>
        </form>
      </dialog>
    </>
  )
}

import { Bookmark, Check, Circle, Heart, UserRound, UsersRound } from 'lucide-react'
import type { Place } from './model'
import { copy, type Lang } from './i18n'
import type { Summary, Flag, MarkFilter } from './marks'
import type { useMarks } from './useMarks'

type Marks = NonNullable<ReturnType<typeof useMarks>>
const filters: MarkFilter[] = [
  'nobody',
  'missingMe',
  'missingFriend',
  'mine',
  'friend',
  'both',
  'favorite',
  'wanted',
]

export function MarkFilters({
  lang,
  filter,
  setFilter,
}: {
  lang: Lang
  filter: MarkFilter | ''
  setFilter: (filter: MarkFilter | '') => void
}) {
  const t = copy[lang]
  return (
    <label className="mark-filter">
      <select
        aria-label={t.activity}
        value={filter}
        onChange={(e) => setFilter(e.target.value as MarkFilter | '')}
      >
        <option value="">
          {t.activity} · {t.all}
        </option>
        {filters.map((key) => (
          <option key={key} value={key}>
            {t[key]}
          </option>
        ))}
      </select>
    </label>
  )
}

export function VisitBadge({ info, lang, friend }: { info: Summary; lang: Lang; friend?: string }) {
  const label = copy[lang][info.state]
  return (
    <span
      className="visit-badge"
      title={label}
      aria-label={label}
      role="img"
      style={{ '--visit': info.color } as React.CSSProperties}
    >
      {info.state === 'nobody' ? (
        <Circle />
      ) : info.state === 'both' ? (
        <UsersRound />
      ) : info.state === 'friend' ? (
        Array.from(friend ?? '')[0] || '★'
      ) : (
        <UserRound />
      )}
    </span>
  )
}

export function PlaceMarks({ marks, place, lang }: { marks: Marks; place: Place; lang: Lang }) {
  const t = copy[lang]
  const { summary, pending, failed, friend } = marks
  const info = summary?.byPlace.get(place.id)
  if (!info) return marks.loadError ? null : <p role="status">{t.markLoading}</p>
  const actions = { visited: Check, favorite: Heart, wanted: Bookmark }
  const names = (field: Flag) =>
    [info.mine?.[field] ? t.you : '', info.friend?.[field] ? friend?.nickname : '']
      .filter(Boolean)
      .join(' · ')
  return (
    <section className="place-marks" aria-label={t.activity}>
      <div className="visit-state" role="status">
        <VisitBadge info={info} lang={lang} friend={friend?.nickname} />
        <div>
          <strong>{names('visited') || t.nobody}</strong>
          <small>{summary?.opened.has(place.area) ? t.districtOpen : t.districtHint}</small>
        </div>
      </div>
      <div className="mark-buttons">
        {(Object.keys(actions) as Flag[]).map((field) => {
          const Icon = actions[field]
          const active = !!info.mine?.[field]
          const label = field === 'visited' ? (active ? t.undoVisit : t.visit) : t[field]
          const busy = pending?.id === place.id && pending.field === field
          return (
            <button
              key={field}
              disabled={!!pending || marks.loadError}
              aria-pressed={active}
              aria-label={label}
              onClick={() => void marks.save({ id: place.id, field, value: !active })}
            >
              <Icon aria-hidden="true" fill={active && field !== 'visited' ? 'currentColor' : 'none'} />
              <span>
                {busy ? t.saving : label}
                {field !== 'visited' && names(field) && <small>{names(field)}</small>}
              </span>
            </button>
          )
        })}
      </div>
      {failed?.id === place.id && !marks.loadError && (
        <div role="alert" className="mark-warning">
          {t.saveError}
          <button onClick={() => void marks.save(failed)}>{t.retry}</button>
        </div>
      )}
    </section>
  )
}

import { Bookmark, Check, Circle, Heart, UserRound, UsersRound } from 'lucide-react'
import type { Place } from './model'
import { copy, type Lang } from './i18n'
import type { Summary, Flag, MarkFilter } from './marks'
import type { useMarks } from './useMarks'
import type { WalkState } from './useWalks'
import { walkCopy } from './walkCopy'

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

export function PlaceMarks({
  marks,
  place,
  lang,
  walks,
}: {
  marks: Marks
  place: Place
  lang: Lang
  walks: WalkState | null
}) {
  const t = copy[lang]
  const wt = walkCopy[lang]
  const repeats =
    walks?.snapshot?.repeats
      .filter((r) => r.mine && r.place === place.id)
      .reduce((sum, r) => sum + r.total, 0) ?? 0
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
          const label =
            field === 'visited' ? (active ? (repeats ? wt.undo : t.undoVisit) : t.visit) : t[field]
          const busy = pending?.id === place.id && pending.field === field
          return (
            <button
              key={field}
              disabled={!!pending || marks.loadError || walks?.busy}
              aria-pressed={active}
              aria-label={label}
              onClick={async () => {
                await marks.save({ id: place.id, field, value: !active })
                if (field === 'visited') void walks?.load()
              }}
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
      {info.mine?.visited && walks && (
        <button
          className="repeat-visit"
          disabled={walks.busy || !!pending || marks.loadError || !walks.snapshot}
          onClick={() => void walks.repeat(place.id)}
        >
          {wt.repeat}
          {repeats > 0 && (
            <small>
              {wt.myCount} · {repeats}
            </small>
          )}
        </button>
      )}
      {failed?.id === place.id && !marks.loadError && (
        <div role="alert" className="mark-warning">
          {t.saveError}
          <button
            onClick={async () => {
              await marks.save(failed)
              if (failed.field === 'visited') void walks?.load()
            }}
          >
            {t.retry}
          </button>
        </div>
      )}
    </section>
  )
}

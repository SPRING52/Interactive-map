import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft,
  Bell,
  CalendarDays,
  ChartNoAxesColumn,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Footprints,
  List,
  NotebookPen,
  Pencil,
  Trophy,
  X,
} from 'lucide-react'
import { copy, type Lang } from './i18n'
import { walkCopy } from './walkCopy'
import type { WalkState } from './useWalks'
import {
  clock,
  dateLabel,
  dayKey,
  duration,
  elapsed,
  localTime,
  monthGrid,
  parseHelsinki,
  shiftMonth,
  walkStats,
  type Walk,
} from './walks'
import type { Summary } from './marks'
import './walks.css'

type Props = { state: WalkState; lang: Lang }
type Context = Props & { places: { id: number; name: string }[]; marks?: Map<number, Summary> }
type Stats = ReturnType<typeof walkStats>
function nameOf(w: Walk, lang: Lang) {
  return w.title || walkCopy[lang].walk + ' ' + dateLabel(w.started_at)
}
function dateTime(iso: string) {
  return dateLabel(iso) + ' · ' + clock(iso)
}

export function WalkBell({ state, lang }: Props) {
  const count = state.snapshot?.inbox.filter((n) => !n.seen && !n.cancelled).length ?? 0
  return (
    <button
      className="walk-bell"
      title={walkCopy[lang].inbox}
      aria-label={walkCopy[lang].inbox}
      onClick={() => state.show('inbox')}
    >
      <Bell />
      {count > 0 && <b>{count > 99 ? '99+' : count}</b>}
    </button>
  )
}
export function StartWalk({ state, lang }: Props) {
  const t = walkCopy[lang]
  if (state.active) return null
  return (
    <button
      className="start-walk"
      disabled={!state.snapshot && !state.offline}
      onClick={() => (state.offline ? void state.load() : state.show('start', crypto.randomUUID()))}
    >
      <Footprints />
      {state.offline ? t.offline + ' ' + copy[lang].retry : t.start}
    </button>
  )
}
export function WalkLinks({ lang, open }: { lang: Lang; open: (tab: 'stats' | 'diary') => void }) {
  const t = walkCopy[lang]
  return (
    <div className="walk-links">
      <button onClick={() => open('diary')}>
        <NotebookPen />
        {t.diary}
      </button>
      <button onClick={() => open('stats')}>
        <ChartNoAxesColumn />
        {t.stats}
      </button>
    </div>
  )
}
function Timer({ walk, offset }: { walk: Walk; offset: number }) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(interval)
  }, [])
  return <time>{duration(Math.min(elapsed(walk), now + offset - Date.parse(walk.started_at)))}</time>
}
function ActivePanel({ state, lang, walk }: Props & { walk: Walk }) {
  const [expanded, toggle] = useState(false)
  const t = walkCopy[lang]
  return (
    <section className="walk-live" aria-label={t.active}>
      <button className="walk-toggle" aria-expanded={expanded} onClick={() => toggle(!expanded)}>
        <Footprints />
        <strong>{t.active}</strong>
        <Timer walk={walk} offset={state.offset} />
        {expanded ? <ChevronUp /> : <ChevronDown />}
      </button>
      {expanded && (
        <div className="walk-expanded">
          <div>
            {t.since}
            <b>{dateTime(walk.started_at)}</b>
          </div>
          <div>
            {t.until}
            <b>{dateTime(walk.ended_at)}</b>
          </div>
          <button
            className="walk-accent"
            onClick={() => {
              toggle(false)
              state.show('finish', walk.id)
            }}
          >
            {t.finish}
          </button>
        </div>
      )}
    </section>
  )
}

function Inbox({ state, lang, places, marks }: Context) {
  const t = walkCopy[lang]
  const inbox = state.snapshot!.inbox
  return (
    <>
      {!inbox.length && <p>{t.none}</p>}
      {inbox.some((n) => !n.seen) && (
        <button
          className="walk-subtle"
          disabled={state.busy}
          onClick={() => void state.send({ op: 'seen', through: inbox[0].id })}
        >
          {t.read}
        </button>
      )}
      {inbox.map((n) => (
        <article key={n.id} className="walk-notice" data-new={!n.seen}>
          <small>
            {!n.seen && <b>{t.unread} · </b>}
            {dateTime(n.occurred)}
          </small>
          <h3>{places.find((p) => p.id === n.place)?.name ?? t.archived}</h3>
          {n.confirmed ? (
            <span>{t.confirmed}</span>
          ) : n.cancelled ? (
            <span>{t.withdrawn}</span>
          ) : (
            <>
              <p>
                {t.newVisit}. {t.question}
              </p>
              <button
                className="walk-accent"
                disabled={state.busy || !marks}
                onClick={() => void state.send({ op: 'confirm', event: n.id })}
              >
                {marks?.get(n.place)?.mine?.visited ? t.confirmAgain : t.confirm}
              </button>
            </>
          )}
        </article>
      ))}
    </>
  )
}

function Calendar({
  lang,
  walks,
  month,
  change,
  day,
  choose,
}: {
  lang: Lang
  walks: Walk[]
  month: string
  change: (m: string) => void
  day: string
  choose: (d: string) => void
}) {
  const t = walkCopy[lang]
  const label = new Intl.DateTimeFormat(lang === 'ru' ? 'ru' : 'uk', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(month + '-01T00:00:00Z'))
  const days = new Set(walks.map((w) => dayKey(w.started_at)))
  return (
    <section className="walk-calendar">
      <div>
        <button aria-label={t.prev} onClick={() => change(shiftMonth(month, -1))}>
          <ChevronLeft />
        </button>
        <strong>{label}</strong>
        <button aria-label={t.next} onClick={() => change(shiftMonth(month, 1))}>
          <ChevronRight />
        </button>
      </div>
      <div>
        {t.weekdays.map((d) => (
          <small key={d}>{d}</small>
        ))}
        {monthGrid(month).map((i) => {
          const key = month + '-' + String(i).padStart(2, '0')
          return i < 1 ? (
            <span key={i} />
          ) : (
            <button
              key={key}
              aria-label={key}
              aria-pressed={day === key}
              data-walk={days.has(key)}
              onClick={() => choose(day === key ? '' : key)}
            >
              {i}
            </button>
          )
        })}
      </div>
    </section>
  )
}

function Awards({ walk, stats, lang }: { walk: Walk; stats: Stats; lang: Lang }) {
  const t = walkCopy[lang]
  return (
    <div className="walk-awards">
      {stats.longest.has(walk.id) && (
        <span>
          <Trophy />
          {t.longest}
        </span>
      )}
      {stats.monthly.has(walk.id) && (
        <span>
          <Trophy />
          {t.monthRecord}
        </span>
      )}
    </div>
  )
}

function StatsPanel({ stats, lang }: { stats: Stats; lang: Lang }) {
  const t = walkCopy[lang]
  const [years, setYears] = useState(false)
  const { total, maxCount, maxTime, bestMonth, bestDate } = stats
  const rows = stats.rows.filter(([k]) => k.length === (years ? 4 : 7))
  return (
    <>
      <dl className="walk-metrics">
        <div>
          <dt>{t.total}</dt>
          <dd>{total.count}</dd>
        </div>
        <div>
          <dt>{t.time}</dt>
          <dd>{duration(total.ms)}</dd>
        </div>
        <div>
          <dt>{t.average}</dt>
          <dd>{total.count ? duration(total.ms / total.count) : '—'}</dd>
        </div>
        <div>
          <dt>{t.repeats}</dt>
          <dd>{total.repeats}</dd>
        </div>
      </dl>
      <h3>
        <Trophy />
        {t.records}
      </h3>
      <div className="walk-best">
        {t.longest}
        <b>{maxTime ? duration(maxTime) + ' · ' + bestDate.split('-').reverse().join('.') : '—'}</b>
      </div>
      <div className="walk-best">
        {t.monthBest}
        <b>{maxCount ? maxCount + ' · ' + bestMonth : '—'}</b>
      </div>
      <div className="walk-tabs">
        <button aria-pressed={!years} onClick={() => setYears(false)}>
          {t.months}
        </button>
        <button aria-pressed={years} onClick={() => setYears(true)}>
          {t.years}
        </button>
      </div>
      {!rows.length ? (
        <p>{t.noStats}</p>
      ) : (
        <div className="walk-table">
          <table>
            <thead>
              <tr>
                {[t.period, t.count, t.times, t.averages, t.visits].map((s) => (
                  <th key={s}>{s}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map(([key, r]) => (
                <tr key={key}>
                  <th scope="row">{key}</th>
                  <td data-label={t.count}>{r.count}</td>
                  <td data-label={t.times}>{duration(r.ms)}</td>
                  <td data-label={t.averages}>{r.count ? duration(r.ms / r.count) : '—'}</td>
                  <td data-label={t.visits}>{r.repeats}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  )
}

function EditWalk({ state, lang, walk }: Props & { walk: Walk }) {
  const t = walkCopy[lang]
  // Keep the revision at which the form was opened, even when the friend saves.
  const [base] = useState(walk)
  const [title, setTitle] = useState(base.title),
    [note, setNote] = useState(base.note)
  const [start, setStart] = useState(localTime(base.started_at)),
    [end, setEnd] = useState(localTime(base.ended_at))
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault()
        const a = parseHelsinki(start, base.started_at),
          b = parseHelsinki(end, base.ended_at)
        if (!a || !b || Date.parse(b) <= Date.parse(a) || Date.parse(b) - Date.parse(a) > 43200000) {
          state.setError('timeError')
          return
        }
        if (
          await state.send({
            op: 'edit',
            id: base.id,
            revision: base.revision,
            title,
            note,
            start: a,
            end: b,
          })
        )
          state.show('detail')
      }}
    >
      <label>
        {t.title}
        <input
          maxLength={80}
          value={title}
          placeholder={nameOf({ ...base, title: '' }, lang)}
          onChange={(e) => setTitle(e.target.value)}
        />
      </label>
      <small>{t.timezone}</small>
      <label>
        {t.sinceDate}
        <input
          type="datetime-local"
          required
          step={1}
          value={start}
          onChange={(e) => setStart(e.target.value)}
        />
      </label>
      <label>
        {t.endDate}
        <input
          type="datetime-local"
          required
          step={1}
          value={end}
          onChange={(e) => setEnd(e.target.value)}
        />
      </label>
      <label>
        {t.note}
        <textarea rows={4} maxLength={3000} value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
      <button disabled={state.busy} className="walk-accent">
        {copy[lang].save}
      </button>
    </form>
  )
}

function Journal({ state, lang, walks, stats }: { walks: Walk[]; stats: Stats } & Props) {
  const t = walkCopy[lang]
  const [calendar, setCalendar] = useState(false)
  const [day, setDay] = useState('')
  const [month, setMonth] = useState(() => dayKey(walks[0]?.started_at ?? Date.now()).slice(0, 7))
  const visible = walks.filter((w) => !calendar || dayKey(w.started_at).startsWith(day || month))
  const walk = walks.find((w) => w.id === state.selected)
  if (state.screen === 'edit' && walk) return <EditWalk {...{ lang, state, walk }} />
  if (state.screen === 'detail' && walk)
    return (
      <>
        <h2>{nameOf(walk, lang)}</h2>
        <small>{t.timezone}</small>
        <dl className="walk-summary">
          <div>
            <dt>{t.since}</dt>
            <dd>{dateTime(walk.started_at)}</dd>
          </div>
          <div>
            <dt>{t.end}</dt>
            <dd>{dateTime(walk.ended_at)}</dd>
          </div>
          <div>
            <dt>{t.duration}</dt>
            <dd>{duration(elapsed(walk))}</dd>
          </div>
        </dl>
        <Awards {...{ walk, stats, lang }} />
        <h3>{t.note}</h3>
        <p className="walk-note">{walk.note || t.noNote}</p>
        <button className="walk-accent" onClick={() => state.show('edit')}>
          <Pencil />
          {t.edit}
        </button>
      </>
    )
  return (
    <>
      <div className="walk-tabs">
        <button aria-pressed={!calendar} onClick={() => setCalendar(false)}>
          <List />
          {t.list}
        </button>
        <button aria-pressed={calendar} onClick={() => setCalendar(true)}>
          <CalendarDays />
          {t.calendar}
        </button>
      </div>
      {calendar && (
        <Calendar
          {...{ walks, lang, month, day }}
          change={(m) => {
            setMonth(m)
            setDay('')
          }}
          choose={setDay}
        />
      )}
      {!visible.length && <p>{day ? t.dateEmpty : calendar && walks.length ? t.noStats : t.empty}</p>}
      {visible.map((w) => (
        <button className="walk-card" key={w.id} onClick={() => state.show('detail', w.id)}>
          <span>
            <small>{dateTime(w.started_at)}</small>
            <strong>{nameOf(w, lang)}</strong>
            <Awards walk={w} stats={stats} lang={lang} />
          </span>
          <time>{duration(elapsed(w))}</time>
          <ChevronRight />
        </button>
      ))}
    </>
  )
}

function WalkDialog(props: Context) {
  const { state, lang } = props
  const { screen, show, busy, active, selected, snapshot } = state
  const t = walkCopy[lang],
    common = copy[lang]
  const ref = useRef<HTMLDialogElement>(null)
  const walks = useMemo(
    () => snapshot?.walks.filter((w) => w.id !== active?.id) ?? [],
    [snapshot, active],
  )
  const stats = useMemo(() => walkStats(walks, snapshot?.repeats ?? []), [walks, snapshot])
  useEffect(() => {
    const d = ref.current!
    d.showModal()
    return () => d.close()
  }, [])
  useEffect(() => {
    ref.current?.scrollTo(0, 0)
  }, [screen])
  const back = screen === 'detail' ? 'diary' : screen === 'edit' ? 'detail' : undefined
  const start = screen === 'start'
  const allowed = start ? !active : active?.id === selected
  return (
    <dialog
      className="walk-dialog"
      ref={ref}
      aria-label={screen === 'detail' ? t.details : t[screen!]}
      onCancel={(e) => {
        e.preventDefault()
        if (!busy) show(back)
      }}
    >
      <header>
        {back && (
          <button disabled={busy} aria-label={t.back} onClick={() => show(back)}>
            <ArrowLeft />
          </button>
        )}
        <strong>{screen === 'detail' ? t.details : t[screen!]}</strong>
        <button disabled={busy} aria-label={common.close} onClick={() => show()}>
          <X />
        </button>
      </header>
      {state.offline && (
        <div className="walk-error">
          {t.offline}
          <button onClick={() => void state.load()}>{common.retry}</button>
        </div>
      )}
      {!snapshot && !state.offline && <p>{t.loading}</p>}
      {snapshot && (
        <>
          {screen === 'inbox' && <Inbox {...props} />}
          {screen === 'stats' && <StatsPanel {...{ lang, stats }} />}
          {(screen === 'detail' || screen === 'diary' || screen === 'edit') && (
            <Journal {...{ state, lang, stats, walks }} />
          )}
          {(start || screen === 'finish') &&
            (allowed ? (
              <>
                <h2>{start ? t.startQuestion : t.endQuestion}</h2>
                {!start && active && <Timer walk={active} offset={state.offset} />}
                <p>{start ? t.startHint : t.endHint}</p>
                <footer>
                  <button disabled={busy} onClick={() => show()}>
                    {common.cancel}
                  </button>
                  <button
                    className="walk-accent"
                    disabled={busy}
                    onClick={async () => {
                      if (await state.send({ op: screen, id: selected }))
                        show(start ? undefined : 'detail')
                    }}
                  >
                    {start ? t.start : t.finish}
                  </button>
                </footer>
              </>
            ) : (
              <p>{start ? t.running : t.noWalk}</p>
            ))}
        </>
      )}
      {state.error && (
        <p className="walk-error" role="alert">
          {t[state.error]}
        </p>
      )}
    </dialog>
  )
}

export function WalkPanel(props: Context) {
  const { state, lang, places } = props
  const t = walkCopy[lang]
  const n = state.popup
  return (
    <>
      {state.active && <ActivePanel {...props} key={state.active.id} walk={state.active} />}
      {state.screen && <WalkDialog {...props} />}
      {!state.screen && (n || state.error || state.receipt || state.finished) && (
        <aside className="walk-toast" role="status">
          <div>
            {state.error ? (
              t[state.error]
            ) : n ? (
              <>
                <small>{t.newVisit}</small>
                <strong>{places.find((p) => p.id === n.place)?.name ?? t.archived}</strong>
              </>
            ) : state.finished ? (
              t.details
            ) : (
              t.again
            )}
          </div>
          {(n || state.finished) && !state.error && (
            <button onClick={() => (n ? state.show('inbox') : state.show('detail', state.finished))}>
              {t.open}
            </button>
          )}
          <button
            aria-label={copy[lang].close}
            onClick={() => {
              state.setError(undefined)
              state.dismiss()
            }}
          >
            <X />
          </button>
        </aside>
      )}
    </>
  )
}

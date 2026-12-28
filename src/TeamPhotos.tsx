import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowLeft, ImagePlus, Images, RefreshCw, Trash2, X } from 'lucide-react'
import { copy, type Lang } from './i18n'
import type { Place } from './model'
import { useTeam } from './team'
import {
  downloadPhoto,
  filePath,
  listPhotos,
  preparePhoto,
  removePhoto,
  savePhoto,
  type Draft,
  type Shot,
} from './photoStorage'

type Props = { place: Place; lang: Lang }

function Photo({ source, lang, alt }: { source: Blob | string; lang: Lang; alt: string }) {
  const { db } = useTeam()!
  const [url, setUrl] = useState('')
  const [failed, setFailed] = useState(false)
  const [attempt, retry] = useState(0)
  const t = copy[lang]
  useEffect(() => {
    const controller = new AbortController()
    let local = ''
    setUrl('')
    setFailed(false)
    const load = async () => {
      try {
        const blob =
          typeof source === 'string'
            ? await downloadPhoto(
                db,
                source,
                AbortSignal.any([controller.signal, AbortSignal.timeout(20000)]),
              )
            : source
        if (!controller.signal.aborted) {
          local = URL.createObjectURL(blob)
          setUrl(local)
        }
      } catch {
        if (!controller.signal.aborted) setFailed(true)
      }
    }
    void load()
    return () => {
      controller.abort()
      if (local) URL.revokeObjectURL(local)
    }
  }, [source, attempt, db])
  if (failed)
    return (
      <button className="photo-retry" onClick={() => retry(attempt + 1)}>
        <RefreshCw />
        {t.retry}
        <small>{t.photoLoadFailed}</small>
      </button>
    )
  return url ? (
    <img src={url} alt={alt} onError={() => setFailed(true)} />
  ) : (
    <span>{t.photoLoading}</span>
  )
}

export function TeamPhotos({ place, lang }: Props) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button className="photo-open" onClick={() => setOpen(true)}>
        <Images />
        {copy[lang].teamPhotos}
      </button>
      {open && <Gallery place={place} lang={lang} close={() => setOpen(false)} />}
    </>
  )
}

function Gallery({ place, lang, close }: Props & { close: () => void }) {
  const { db, me, profiles } = useTeam()!
  const t = copy[lang]
  const dialog = useRef<HTMLDialogElement>(null)
  const file = useRef<HTMLInputElement>(null)
  const [photos, setPhotos] = useState<Shot[]>()
  const [listError, setListError] = useState(false)
  const [limit, setLimit] = useState(12)
  const [selected, select] = useState<string>()
  const [draft, setDraft] = useState<Draft>()
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState(0)
  const [error, setError] = useState<'photoFormat' | 'photoFailed' | 'deleteFailed'>()
  const [confirm, setConfirm] = useState(false)
  const owners = profiles.map((p) => p.id).join(',')
  const active = photos?.find((p) => filePath(p) === selected)
  const author = (p: Shot) =>
    p.owner === me.id ? t.you : profiles.find((profile) => profile.id === p.owner)?.nickname
  const request = useRef<AbortController | null>(null)
  const refresh = useCallback(async () => {
    request.current?.abort()
    const controller = new AbortController()
    request.current = controller
    try {
      const results = await listPhotos(
        db,
        owners.split(','),
        place.id,
        AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]),
      )
      if (!controller.signal.aborted) {
        setPhotos(results)
        setListError(false)
      }
    } catch {
      if (!controller.signal.aborted) setListError(true)
    }
  }, [db, owners, place.id])

  useEffect(() => {
    const d = dialog.current!
    d.showModal()
    return () => d.close()
  }, [])
  useEffect(() => {
    const visible = () => {
      if (!document.hidden) void refresh()
    }
    void refresh()
    const interval = window.setInterval(visible, 30000)
    document.addEventListener('visibilitychange', visible)
    window.addEventListener('online', visible)
    return () => {
      request.current?.abort()
      window.clearInterval(interval)
      document.removeEventListener('visibilitychange', visible)
      window.removeEventListener('online', visible)
    }
  }, [refresh])

  async function prepare(input: File) {
    setError(undefined)
    setBusy(true)
    try {
      setDraft(await preparePhoto(input))
    } catch {
      setError('photoFormat')
    } finally {
      setBusy(false)
    }
  }
  async function send() {
    if (!draft || busy) return
    setError(undefined)
    setBusy(true)
    setProgress(0)
    try {
      await savePhoto(db, me.id, place.id, draft, setProgress)
      setDraft(undefined)
      await refresh()
    } catch {
      setError('photoFailed')
    } finally {
      setBusy(false)
    }
  }
  async function remove() {
    if (!active || !confirm || busy) return
    setError(undefined)
    setBusy(true)
    try {
      await removePhoto(db, me.id, active)
      setPhotos((current) => current?.filter((p) => filePath(p) !== selected))
    } catch {
      setError('deleteFailed')
    } finally {
      setConfirm(false)
      select(undefined)
      setBusy(false)
      void refresh()
    }
  }
  const back = () => {
    setConfirm(false)
    select(undefined)
    setDraft(undefined)
    setError(undefined)
  }
  return (
    <dialog
      className="gallery"
      ref={dialog}
      aria-label={t.teamPhotos}
      onCancel={(event) => {
        event.preventDefault()
        if (!busy) active || draft ? back() : close()
      }}
    >
      <header>
        {active && (
          <button aria-label={t.toGallery} disabled={busy} onClick={back}>
            <ArrowLeft />
          </button>
        )}
        <div>
          <strong>{t.teamPhotos}</strong>
          <small>{place.name}</small>
        </div>
        {!active && !draft && (
          <button
            disabled={busy}
            aria-label={t.refreshPhotos}
            onClick={() => {
              setError(undefined)
              void refresh()
            }}
          >
            <RefreshCw />
          </button>
        )}
        <button disabled={busy} aria-label={t.close} onClick={close}>
          <X />
        </button>
      </header>
      {error && <p role="alert">{t[error]}</p>}
      {active ? (
        <>
          <div className="photo-view">
            <Photo key={selected} source={filePath(active)} lang={lang} alt={place.name} />
          </div>
          <p>
            {author(active)} · {new Date(active.created).toLocaleDateString(lang === 'ru' ? 'ru' : 'uk')}
          </p>
          {active.owner === me.id &&
            (confirm ? (
              <>
                <p role="alert">{t.deleteConfirm}</p>
                <footer>
                  <button disabled={busy} onClick={() => setConfirm(false)}>
                    {t.cancel}
                  </button>
                  <button disabled={busy} className="danger" onClick={remove}>
                    {t.deletePhoto}
                  </button>
                </footer>
              </>
            ) : (
              <button className="photo-action" onClick={() => setConfirm(true)}>
                <Trash2 />
                {t.deletePhoto}
              </button>
            ))}
        </>
      ) : draft ? (
        <>
          <div className="photo-view">
            <Photo source={draft.full} lang={lang} alt={place.name} />
          </div>
          <p>{t.photoHint}</p>
          {busy && (
            <div role="status">
              {t.photoSending} <progress max={2} value={progress} />
            </div>
          )}
          <footer>
            <button disabled={busy} onClick={back}>
              {t.cancel}
            </button>
            <button disabled={busy} className="primary" onClick={send}>
              {error ? t.retry : t.sendPhoto}
            </button>
          </footer>
        </>
      ) : (
        <>
          <input
            hidden
            ref={file}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={(event) => {
              const input = event.target.files?.[0]
              event.target.value = ''
              if (input) void prepare(input)
            }}
          />
          <button className="photo-action primary" disabled={busy} onClick={() => file.current?.click()}>
            <ImagePlus />
            {busy ? t.photoPreparing : t.choosePhoto}
          </button>
          <p>{t.photoHint}</p>
          {listError ? (
            <p role="alert">{t.photoListFailed}</p>
          ) : !photos ? (
            <p role="status">{t.photoLoading}</p>
          ) : (
            !photos.length && <p>{t.noPhotos}</p>
          )}
          <div className="photo-grid">
            {photos?.slice(0, limit).map((shot) => (
              <div key={filePath(shot)} className="photo-tile">
                <Photo source={filePath(shot, true)} lang={lang} alt="" />
                <button
                  disabled={busy}
                  onClick={() => {
                    setConfirm(false)
                    setError(undefined)
                    select(filePath(shot))
                  }}
                >
                  {author(shot)} ·{' '}
                  {new Date(shot.created).toLocaleDateString(lang === 'ru' ? 'ru' : 'uk')}
                </button>
              </div>
            ))}
          </div>
          {photos && photos.length > limit && (
            <button className="photo-action" onClick={() => setLimit(limit + 12)}>
              {t.morePhotos}
            </button>
          )}
        </>
      )}
    </dialog>
  )
}

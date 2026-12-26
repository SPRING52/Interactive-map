import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { Bike, Compass, Mountain, Ship, Star, Trees, X } from 'lucide-react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { Brand } from './Art'
import { copy, type Lang } from './i18n'

const avatars = {
  compass: Compass,
  mountain: Mountain,
  star: Star,
  bike: Bike,
  trees: Trees,
  ship: Ship,
}
type Profile = { id: string; nickname: string; color: string; avatar: keyof typeof avatars }
type Team = {
  db: SupabaseClient
  me: Profile
  profiles: Profile[]
  refresh: () => void
  logout: () => void
}
const context = createContext<Team | null>(null)
const url = import.meta.env.VITE_SUPABASE_URL
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY
const local = ['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname)
const preview = local && import.meta.env.MODE !== 'private' && !url && !key
const configured =
  typeof url === 'string' &&
  /^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(url) &&
  typeof key === 'string' &&
  key.startsWith('sb_publishable_')

export function TeamGate({ lang, children }: { lang: Lang; children: ReactNode }) {
  const [db, setDb] = useState<SupabaseClient>()
  const [user, setUser] = useState<string>()
  const [profiles, setProfiles] = useState<Profile[]>([])
  const [error, setError] = useState(false)
  const [loading, setLoading] = useState(true)
  const [unavailable, setUnavailable] = useState(false)
  const [revision, refresh] = useState(0)
  const t = copy[lang]
  const me = profiles.find((p) => p.id === user)
  useEffect(() => {
    if (!configured) return
    let active = true
    import('@supabase/supabase-js')
      .then(({ createClient }) => {
        if (active) setDb(createClient(url, key, { auth: { flowType: 'pkce' } }))
      })
      .catch(() => {
        setError(true)
        setLoading(false)
      })
    return () => {
      active = false
    }
  }, [])
  useEffect(() => {
    if (!db) return
    const { data } = db.auth.onAuthStateChange((event, session) => {
      setUser(session?.user.id)
      if (!session) {
        setProfiles([])
        setLoading(false)
      }
      if (event === 'SIGNED_OUT') setError(false)
    })
    return () => data.subscription.unsubscribe()
  }, [db])
  useEffect(() => {
    if (!db || !user) return
    let active = true
    let next = 0
    async function load() {
      const request = ++next
      const { data, error } = await db!.from('profiles').select('id,nickname,avatar,color').order('id')
      if (!active || request !== next) return
      const valid = !error && data?.some((p) => p.id === user)
      setError(!valid)
      setLoading(false)
      setProfiles(valid ? (data as Profile[]) : [])
    }
    void load()
    const channel = db.channel('team-profiles')
    for (const event of ['INSERT', 'UPDATE'] as const) {
      channel.on('postgres_changes', { event, schema: 'public', table: 'profiles' }, () => void load())
    }
    channel.subscribe((status) => {
      if (status === 'SUBSCRIBED') void load()
    })
    const onFocus = () => void load()
    window.addEventListener('focus', onFocus)
    window.addEventListener('online', onFocus)
    return () => {
      active = false
      window.removeEventListener('focus', onFocus)
      window.removeEventListener('online', onFocus)
      void db.removeChannel(channel)
    }
  }, [db, user, revision])
  async function login() {
    if (!db) return
    setError(false)
    setUnavailable(false)
    setLoading(true)
    try {
      const settings = await fetch(url + '/auth/v1/settings', {
        headers: { apikey: key },
        cache: 'no-store',
        signal: AbortSignal.timeout(10000),
      })
      if (!settings.ok) throw Error('Auth settings')
      if ((await settings.json()).external?.google !== true) {
        setUnavailable(true)
        return
      }
      const { error } = await db.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: location.origin + '/',
          queryParams: { prompt: 'select_account' },
        },
      })
      if (error) setError(true)
    } catch {
      setError(true)
    } finally {
      setLoading(false)
    }
  }
  async function logout() {
    setProfiles([])
    setUser(undefined)
    if (db) {
      const { error } = await db.auth.signOut({ scope: 'local' })
      if (error) setError(true)
    }
  }
  if (preview) return children
  if (db && me)
    return (
      <context.Provider value={{ db, me, profiles, refresh: () => refresh((r) => r + 1), logout }}>
        {children}
      </context.Provider>
    )
  return (
    <main className="loading">
      <section className="gate">
        <Brand />
        <p role="status">{!configured || unavailable ? t.config : error ? t.denied : t.private}</p>
        {configured && !loading && (
          <button className="primary" onClick={user ? logout : db ? login : () => location.reload()}>
            {user ? t.exit : db && !unavailable ? t.login : t.retry}
          </button>
        )}
      </section>
    </main>
  )
}

function Badge({ profile }: { profile: Profile }) {
  const Icon = avatars[profile.avatar]
  return (
    <span className="badge" style={{ backgroundColor: profile.color }}>
      <Icon />
    </span>
  )
}

export function ProfileMenu({ lang }: { lang: Lang }) {
  const team = useContext(context)
  const modal = useRef<HTMLDialogElement>(null)
  const [draft, setDraft] = useState<Profile>()
  const [failed, setFailed] = useState(false)
  const [busy, setBusy] = useState(false)
  const t = copy[lang]
  if (!team) return null
  const { db, me, profiles, logout, refresh } = team
  async function save() {
    if (!draft || busy) return
    setBusy(true)
    const { error } = await db
      .from('profiles')
      .update({ nickname: draft.nickname.trim(), avatar: draft.avatar, color: draft.color })
      .eq('id', me.id)
      .select('id')
      .single()
    setBusy(false)
    setFailed(!!error)
    if (!error) {
      refresh()
      modal.current?.close()
    }
  }
  return (
    <>
      <button
        className="account"
        title={t.profile}
        onClick={() => {
          setDraft(me)
          setFailed(false)
          modal.current?.showModal()
        }}
      >
        <Badge profile={me} />
      </button>
      <dialog className="team" ref={modal}>
        <button className="close" title={t.close} onClick={() => modal.current?.close()}>
          <X />
        </button>
        <h1>{t.team}</h1>
        {profiles.map((p) => (
          <p className="member" key={p.id}>
            <Badge profile={p} />
            {p.nickname}
          </p>
        ))}
        {draft && (
          <form
            onSubmit={(e) => {
              e.preventDefault()
              void save()
            }}
          >
            <label>
              {t.nickname}
              <input
                required
                maxLength={32}
                value={draft.nickname}
                onChange={(e) => setDraft({ ...draft, nickname: e.target.value })}
              />
            </label>
            <label>
              {t.color}
              <input
                type="color"
                value={draft.color}
                onChange={(e) => setDraft({ ...draft, color: e.target.value })}
              />
            </label>
            <fieldset>
              <legend>{t.avatar}</legend>
              {(Object.keys(avatars) as Profile['avatar'][]).map((avatar, i) => (
                <button
                  key={avatar}
                  type="button"
                  aria-label={t.avatar + ' ' + (i + 1)}
                  aria-pressed={draft.avatar === avatar}
                  onClick={() => setDraft({ ...draft, avatar })}
                >
                  <Badge profile={{ ...draft, avatar }} />
                </button>
              ))}
            </fieldset>
            {failed && <p role="alert">{t.denied}</p>}
            <button className="primary" disabled={busy || !draft.nickname.trim()}>
              {t.save}
            </button>
          </form>
        )}
        <button className="logout" onClick={logout}>
          {t.exit}
        </button>
      </dialog>
    </>
  )
}

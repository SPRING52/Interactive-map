import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { Bike, Compass, Mountain, Ship, Star, Trees, X } from 'lucide-react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { Brand, Version } from './Art'
import { copy, type Lang } from './i18n'
import { WalkLinks } from './WalkPanel'

const avatars = {
  compass: Compass,
  mountain: Mountain,
  star: Star,
  bike: Bike,
  trees: Trees,
  ship: Ship,
}
export type Profile = { id: string; nickname: string; color: string; avatar: keyof typeof avatars }
type Team = {
  db: SupabaseClient
  me: Profile
  profiles: Profile[]
  refresh: () => void
  logout: () => void
}
const context = createContext<Team | null>(null)
export const useTeam = () => useContext(context)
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
  const [error, setError] = useState(false)
  const [loading, setLoading] = useState(true)
  const [unavailable, setUnavailable] = useState(false)
  const t = copy[lang]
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
      if (!session) setLoading(false)
      if (event === 'SIGNED_OUT') setError(false)
    })
    return () => data.subscription.unsubscribe()
  }, [db])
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
    setLoading(true)
    setUser(undefined)
    try {
      const result = await db?.auth.signOut({ scope: 'local' })
      if (result?.error) setError(true)
    } catch {
      setError(true)
    } finally {
      setLoading(false)
    }
  }
  if (preview) return children
  if (db && user)
    return (
      <TeamSession key={user} db={db} user={user} lang={lang} logout={logout}>
        {children}
      </TeamSession>
    )
  return (
    <main className="loading">
      <section className="gate">
        <Version />
        <Brand />
        <p role="status">{!configured || unavailable ? t.config : error ? t.denied : t.private}</p>
        {configured && !loading && (
          <button className="primary" onClick={db ? login : () => location.reload()}>
            {db && !unavailable ? t.login : t.retry}
          </button>
        )}
      </section>
    </main>
  )
}

// A change of account unmounts the entire private tree before checking the new membership.
function TeamSession({
  db,
  user,
  lang,
  logout,
  children,
}: Pick<Team, 'db' | 'logout'> & {
  user: string
  lang: Lang
  children: ReactNode
}) {
  const [profiles, setProfiles] = useState<Profile[]>()
  const request = useRef<AbortController | null>(null)
  const t = copy[lang]
  const me = profiles?.find((p) => p.id === user)
  const refresh = useCallback(async () => {
    request.current?.abort()
    const controller = new AbortController()
    request.current = controller
    const { data, error } = await db
      .from('profiles')
      .select('id,nickname,avatar,color')
      .order('id')
      .abortSignal(AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]))
    if (controller.signal.aborted) return
    request.current = null
    setProfiles(!error && data?.some((p) => p.id === user) ? (data as Profile[]) : [])
  }, [db, user])
  useEffect(() => {
    void refresh()
    const channel = db.channel('team-profiles')
    for (const event of ['INSERT', 'UPDATE'] as const) {
      channel.on('postgres_changes', { event, schema: 'public', table: 'profiles' }, refresh)
    }
    channel.subscribe((status) => {
      if (status === 'SUBSCRIBED') void refresh()
    })
    // Revoking an invitation does not generate an event on public.profiles.
    const checkVisible = () => {
      if (!document.hidden && !request.current) void refresh()
    }
    const timer = window.setInterval(checkVisible, 60000)
    document.addEventListener('visibilitychange', checkVisible)
    window.addEventListener('focus', checkVisible)
    window.addEventListener('online', refresh)
    return () => {
      request.current?.abort()
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', checkVisible)
      window.removeEventListener('focus', checkVisible)
      window.removeEventListener('online', refresh)
      void db.removeChannel(channel)
    }
  }, [db, refresh])
  if (me && profiles)
    return <context.Provider value={{ db, me, profiles, refresh, logout }}>{children}</context.Provider>
  return (
    <main className="loading">
      <section className="gate">
        <Version />
        <Brand />
        <p role="status">{profiles ? t.denied : t.checking}</p>
        {profiles && (
          <button
            className="primary"
            onClick={() => {
              setProfiles(undefined)
              void refresh()
            }}
          >
            {t.retry}
          </button>
        )}
        <button className="logout" onClick={logout}>
          {t.exit}
        </button>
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

export function ProfileMenu({
  lang,
  openWalks,
}: {
  lang: Lang
  openWalks?: (tab: 'stats' | 'diary') => void
}) {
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
        {openWalks && (
          <WalkLinks
            lang={lang}
            open={(tab) => {
              modal.current?.close()
              openWalks(tab)
            }}
          />
        )}
        {profiles.map((p) => (
          <p className="member" key={p.id}>
            <Badge profile={p} />
            <span>{p.nickname}</span>
            {p.id === me.id && <small>{t.you}</small>}
          </p>
        ))}
        {profiles.length === 1 && <p className="solo">{t.solo}</p>}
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
            {failed && <p role="alert">{t.saveFailed}</p>}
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

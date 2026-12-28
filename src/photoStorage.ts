import type { SupabaseClient } from '@supabase/supabase-js'

export type Shot = { owner: string; folder: string; name: string; created: string }
export type Draft = { full: Blob; thumb: Blob; name: string }
const bucket = 'team-photos'
const directory = (user: string, place: number) => user + '/places/' + place
export const filePath = (shot: Shot, small = false) =>
  shot.folder + (small ? '/thumb/' : '/full/') + shot.name

// Only pixels are encoded. Never send the source file, its name or its EXIF data.
export async function preparePhoto(file: File): Promise<Draft> {
  if (
    !['image/jpeg', 'image/webp', 'image/png'].includes(file.type) ||
    !file.size ||
    file.size > 20 * 1024 ** 2
  )
    throw Error('format')
  const image = await createImageBitmap(file, { imageOrientation: 'from-image' })
  try {
    const canvas = document.createElement('canvas')
    async function encode(edge: number, quality: number) {
      const ratio = Math.min(1, edge / Math.max(image.width, image.height))
      canvas.width = Math.max(1, Math.round(image.width * ratio))
      canvas.height = Math.max(1, Math.round(image.height * ratio))
      const context = canvas.getContext('2d')!
      context.fillStyle = 'white'
      context.fillRect(0, 0, canvas.width, canvas.height)
      context.drawImage(image, 0, 0, canvas.width, canvas.height)
      return new Promise<Blob>((resolve, reject) =>
        canvas.toBlob(
          (b) => (b && b.size <= 5242880 ? resolve(b) : reject(Error('encode'))),
          'image/jpeg',
          quality,
        ),
      )
    }
    const full = await encode(1600, 0.83)
    const thumb = await encode(320, 0.76)
    return { full, thumb, name: crypto.randomUUID() + '.jpg' }
  } finally {
    image.close()
  }
}

export async function listPhotos(
  db: SupabaseClient,
  owners: string[],
  place: number,
  signal: AbortSignal,
) {
  const groups = await Promise.all(
    owners.map(async (owner) => {
      const folder = directory(owner, place)
      const shots: Shot[] = []
      for (let offset = 0; ; offset += 100) {
        const { data, error } = await db.storage.from(bucket).list(
          folder + '/full',
          {
            offset,
            limit: 100,
            sortBy: { column: 'name', order: 'asc' },
          },
          { signal, cache: 'no-store' },
        )
        if (error) throw error
        for (const row of data) {
          if (row.created_at && /^[a-f0-9-]{36}\.jpg$/.test(row.name))
            shots.push({ owner, folder, name: row.name, created: row.created_at })
        }
        if (data.length < 100) return shots
      }
    }),
  )
  return groups.flat().sort((a, b) => Date.parse(b.created) - Date.parse(a.created))
}

export async function downloadPhoto(db: SupabaseClient, path: string, signal: AbortSignal) {
  const { data, error } = await db.storage.from(bucket).download(path, {}, { signal, cache: 'no-store' })
  if (error || data.type !== 'image/jpeg') throw Error('download')
  return data
}

export async function savePhoto(
  db: SupabaseClient,
  owner: string,
  place: number,
  draft: Draft,
  progress: (value: number) => void,
) {
  const storage = db.storage.from(bucket)
  const shot = { owner, folder: directory(owner, place), name: draft.name, created: '' }
  // The full image is the gallery entry. A retry reuses this draft's random ID.
  async function send(small: boolean) {
    const path = filePath(shot, small)
    const { error } = await storage.upload(path, small ? draft.thumb : draft.full, { cacheControl: '0' })
    if (!error) return
    // A previous response may have been lost. Never overwrite an existing object.
    const { data } = await storage.list(
      path.slice(0, path.lastIndexOf('/')),
      { search: draft.name },
      { signal: AbortSignal.timeout(15000) },
    )
    if (data?.some((row) => row.name === draft.name)) return
    // Remove the thumbnail only if the server confirmed there is no full image.
    if (!small && data) await storage.remove([filePath(shot, true)])
    throw error
  }
  await send(true)
  progress(1)
  await send(false)
  progress(2)
}

export async function removePhoto(db: SupabaseClient, owner: string, shot: Shot) {
  if (owner !== shot.owner) throw Error('owner')
  const { data, error } = await db.storage.from(bucket).remove([filePath(shot), filePath(shot, true)])
  if (error || !data.some((row) => row.name === filePath(shot))) throw Error('remove')
}

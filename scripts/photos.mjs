import { readFile, writeFile } from 'node:fs/promises'
const read = async (file) => JSON.parse(await readFile(file, 'utf8'))
const units = await read('.cache/units.json')
const places = await read('public/data/places.json')
const photos = {}
const queue = units.filter((x) => places.some((y) => y.id === x.id) && x.picture_url)
async function check() {
  while (queue.length) {
    const u = queue.shift()
    const url = new URL(u.picture_url)
    if (
      url.protocol !== 'https:' ||
      url.searchParams.has('ticket') ||
      /sharepoint|flickr/.test(url.hostname)
    )
      continue
    try {
      const r = await fetch(url, {
        headers: { Range: 'bytes=0-2047' },
        signal: AbortSignal.timeout(12000),
      })
      const type = r.headers.get('content-type')
      await r.body?.cancel()
      if (!r.ok || !type?.startsWith('image/')) {
        console.warn('unavailable', u.id, r.status)
        continue
      }
      const caption = u.picture_caption_fi ?? ''
      photos[u.id] = {
        url: url.href,
        credit: caption.includes('Kuva:')
          ? caption.split('Kuva:').pop().trim()
          : 'City of Helsinki Service Map',
        license: 'CC BY 4.0',
        source: 'https://servicemap.hel.fi/fi/unit/' + u.id,
      }
    } catch {
      console.warn('unavailable', u.id)
    }
  }
}
await Promise.all([check(), check(), check()])
await writeFile('src/photos.json', JSON.stringify(photos, null, 2))
console.log('Verified', Object.keys(photos).length)

// Server-only: fetch a YouTube video's captions (auto or uploaded), no API key.
// YouTube sometimes refuses data-center requests; callers fall back to a pasted
// transcript when this throws.

const WATCH = id => `https://www.youtube.com/watch?v=${id}`
const T = () => AbortSignal.timeout(15000) // never hang the request on YouTube

const decode = s => s
  .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
  .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))

export async function fetchYouTubeSnippets(videoId) {
  const page = await fetch(WATCH(videoId), { headers: { 'Accept-Language': 'en-US,en;q=0.9' }, signal: T() }).then(r => r.text())
  const key = page.match(/"INNERTUBE_API_KEY":"([^"]+)"/)?.[1]
  if (!key) throw new Error('YouTube did not return the video page.')
  const player = await fetch(`https://www.youtube.com/youtubei/v1/player?key=${key}&prettyPrint=false`, {
    method: 'POST',
    signal: T(),
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ context: { client: { clientName: 'ANDROID', clientVersion: '20.10.38' } }, videoId }),
  }).then(r => r.json())
  const tracks = player?.captions?.playerCaptionsTracklistRenderer?.captionTracks || []
  if (!tracks.length) throw new Error(player?.playabilityStatus?.reason || 'This video has no captions yet.')
  const track = tracks.find(t => t.languageCode?.startsWith('en') && t.kind !== 'asr') || tracks.find(t => t.languageCode?.startsWith('en')) || tracks[0]
  const xml = await fetch(track.baseUrl.replace(/&fmt=[^&]+/, ''), { signal: T() }).then(r => r.text())
  const out = []
  for (const m of xml.matchAll(/<text start="([\d.]+)"[^>]*>([\s\S]*?)<\/text>/g)) {
    out.push({ start: Number(m[1]), text: decode(m[2].replace(/<[^>]+>/g, '')) })
  }
  if (!out.length) throw new Error('The captions came back empty.')
  return out
}

// Title, channel, length and publish date for the admin's "Fill in from YouTube".
// oEmbed (title) almost always works; the watch page (length, date) can be refused
// from a data center, in which case those two fields just stay empty.
export async function fetchYouTubeMeta(videoId) {
  const out = { title: '', channel: '', seconds: null, date: '' }
  const o = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(WATCH(videoId))}`, { signal: T() })
  if (!o.ok) throw new Error(o.status === 404 || o.status === 401 ? 'YouTube could not find that video (private or deleted?).' : `YouTube returned ${o.status}.`)
  const oj = await o.json()
  out.title = oj.title || ''
  out.channel = oj.author_name || ''
  try {
    const page = await fetch(WATCH(videoId), { headers: { 'Accept-Language': 'en-US,en;q=0.9' }, signal: T() }).then(r => r.text())
    const secs = page.match(/"lengthSeconds":"(\d+)"/)?.[1]
    if (secs) out.seconds = Number(secs)
    const date = page.match(/"(?:publishDate|uploadDate)":"(\d{4}-\d{2}-\d{2})/)?.[1] || page.match(/itemprop="(?:datePublished|uploadDate)" content="(\d{4}-\d{2}-\d{2})/)?.[1]
    if (date) out.date = date
  } catch { /* length and date stay empty */ }
  return out
}

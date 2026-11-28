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

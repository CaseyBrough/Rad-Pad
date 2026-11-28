import { adminKeyOk } from '../../lib/resend'
import { ytId } from '../../lib/youtube'
import { fetchYouTubeMeta } from '../../lib/youtubeTranscript'

// Admin: POST { k, url } → { title, channel, seconds, date } for a YouTube link.
export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store')
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return res.status(405).json({ error: 'method-not-allowed' }) }
  const { k, url } = req.body || {}
  if (!(await adminKeyOk(k))) return res.status(401).json({ error: 'bad-key' })
  const id = ytId(url)
  if (!id) return res.status(400).json({ error: 'not-youtube' })
  try {
    return res.status(200).json(await fetchYouTubeMeta(id))
  } catch (e) {
    return res.status(502).json({ error: 'youtube', detail: e.message })
  }
}

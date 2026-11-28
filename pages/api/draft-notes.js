import Anthropic from '@anthropic-ai/sdk'
import { adminKeyOk } from '../../lib/resend'
import { supabase } from '../../lib/supabase'
import { draftCallNotes, linesFromSnippets } from '../../lib/callNotes'
import { fetchYouTubeSnippets } from '../../lib/youtubeTranscript'
import { ytId } from '../../lib/youtube'

// Drafts call notes for one recording and saves them.
// POST { k, recording_id, transcript? }
// Transcript source, in order: pasted in this request, already stored, YouTube captions.

export const config = { maxDuration: 300 }
const sleep = ms => new Promise(r => setTimeout(r, ms))

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store')
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return res.status(405).json({ error: 'method-not-allowed' }) }
  const { k, recording_id, transcript } = req.body || {}
  if (typeof recording_id !== 'string') return res.status(400).json({ error: 'bad-request' })
  if (!(await adminKeyOk(k))) { await sleep(800); return res.status(401).json({ error: 'bad-key' }) }
  if (!process.env.ANTHROPIC_API_KEY) return res.status(503).json({ error: 'not-configured', detail: 'Add ANTHROPIC_API_KEY in Vercel to draft notes.' })

  const { data: recs } = await supabase.rpc('admin_rows', { k, p_table: 'recordings' })
  const rec = Array.isArray(recs) ? recs.find(r => r.id === recording_id) : null
  if (!rec) return res.status(404).json({ error: 'not-found' })

  let text = typeof transcript === 'string' && transcript.trim().length > 200 ? transcript.trim() : null
  let source = text ? 'pasted' : null
  if (!text) {
    const { data: stored } = await supabase.rpc('admin_transcript_get', { k, p_recording: recording_id })
    if (stored) { text = stored; source = 'stored' }
  }
  if (!text) {
    const vid = ytId(rec.video_url)
    if (!vid) return res.status(422).json({ error: 'no-transcript', detail: 'No YouTube link to read captions from. Paste the transcript instead.' })
    try {
      text = linesFromSnippets(await fetchYouTubeSnippets(vid))
      source = 'youtube'
    } catch (e) {
      return res.status(422).json({ error: 'no-transcript', detail: `Couldn't read the YouTube captions (${e.message}). Paste the transcript instead.` })
    }
  }
  if (source !== 'stored') await supabase.rpc('admin_transcript_put', { k, p_recording: recording_id, p_body: text, p_source: source })

  try {
    const notes = await draftCallNotes({ title: rec.title, host: rec.host, date: rec.date, callType: rec.call_type, description: rec.description, transcript: text })
    const { error } = await supabase.rpc('admin_set_notes', { k, p_recording: recording_id, p_notes: notes })
    if (error) return res.status(500).json({ error: 'save-failed', detail: error.message })
    return res.status(200).json({ ok: true, notes, source })
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) return res.status(502).json({ error: 'model', detail: 'The Anthropic API key was rejected. Check ANTHROPIC_API_KEY in Vercel.' })
    if (e instanceof Anthropic.RateLimitError) return res.status(429).json({ error: 'model', detail: 'Anthropic rate limit hit. Wait a minute and try again.' })
    if (e instanceof Anthropic.APIError) return res.status(502).json({ error: 'model', detail: `Anthropic API error ${e.status}: ${e.message}` })
    return res.status(502).json({ error: 'model', detail: e.message })
  }
}

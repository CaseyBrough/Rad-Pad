import { supabase } from '../../lib/supabase'
import { adminKeyOk, FROM, REPLY_TO } from '../../lib/resend'
import { sendOne } from '../../lib/sendOne'
import { nextStepsEmail } from '../../lib/emails/interviewEmails'
import { zoomConfigured } from '../../lib/zoom'

// Admin > New Applications > "Next steps": emails an applicant a message plus
// interview times they can book (see /interview and /api/interview-book).
// POST { k, id, message, slots: [ISO], duration, zoom, preview? }
//   preview: true -> { html } only, nothing saved or sent
// Otherwise creates the invite (replacing an unbooked one), marks the
// application "interview", sends the email and logs it. A failed email keeps
// the invite and returns emailed: false.

const sleep = ms => new Promise(r => setTimeout(r, ms))
const DURATIONS = [15, 20, 30, 45, 60]

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store')
  // GET: tells the admin card whether bookings get their own Zoom meeting.
  if (req.method === 'GET') return res.status(200).json({ zoom: zoomConfigured() })
  if (req.method !== 'POST') { res.setHeader('Allow', 'GET, POST'); return res.status(405).json({ error: 'method-not-allowed' }) }
  const { k, id, message, slots, duration, zoom, preview } = req.body || {}

  const msg = typeof message === 'string' ? message.trim() : ''
  const dur = DURATIONS.includes(Number(duration)) ? Number(duration) : 30
  const zoomUrl = zoomConfigured() ? '' : typeof zoom === 'string' ? zoom.trim() : ''
  const times = Array.isArray(slots) ? slots.map(s => new Date(s)).filter(d => !isNaN(d)) : []
  if (typeof id !== 'string' || !msg || msg.length > 5000) return res.status(400).json({ error: 'bad-request', message: 'Write a message first.' })
  if (!times.length || times.length > 8 || times.length !== slots.length) return res.status(400).json({ error: 'bad-slots', message: 'Add 1 to 8 times.' })
  if (times.some(d => d.getTime() < Date.now())) return res.status(400).json({ error: 'slot-in-past', message: 'One of the times is in the past.' })
  if (zoomUrl && (!/^https:\/\//i.test(zoomUrl) || zoomUrl.length > 500)) return res.status(400).json({ error: 'bad-zoom', message: 'The Zoom link should start with https://' })
  if (!(await adminKeyOk(k))) { await sleep(800); return res.status(401).json({ error: 'bad-key' }) }

  const iso = [...new Set(times.map(d => d.toISOString()))].sort()

  if (preview) {
    const mail = nextStepsEmail({ message: msg, slots: iso, duration: dur, token: 'preview' })
    return res.status(200).json({ ok: true, subject: mail.subject, html: mail.html })
  }
  if (!process.env.RESEND_API_KEY) return res.status(503).json({ error: 'not-configured' })

  const { data: inv, error } = await supabase.rpc('admin_intake_invite', { k, row_id: id, p_slots: iso, p_duration: dur, p_zoom: zoomUrl || null })
  if (error) {
    const known = ['already-booked', 'not-found', 'slot-in-past', 'no-slots']
    const code = known.find(c => error.message.includes(c))
    if (code) return res.status(409).json({ error: code })
    console.error('intake invite failed', error.message)
    return res.status(500).json({ error: 'failed' })
  }

  const mail = nextStepsEmail({ message: msg, slots: iso, duration: dur, token: inv.token })
  const emailed = await sendOne({ from: FROM(), to: [inv.email], reply_to: REPLY_TO(), subject: mail.subject, html: mail.html, text: mail.text }, 'next-steps email')
  await supabase.rpc('admin_intake_log', { k, row_id: id, p_kind: 'email_next_steps', p_detail: `${iso.length} time${iso.length === 1 ? '' : 's'} offered`, p_ok: emailed })
  return res.status(200).json({ ok: true, emailed })
}

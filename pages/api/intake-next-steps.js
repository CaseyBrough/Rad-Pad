import { supabase } from '../../lib/supabase'
import { adminKeyOk, FROM, REPLY_TO } from '../../lib/resend'
import { sendOne } from '../../lib/sendOne'
import { nextStepsEmail } from '../../lib/emails/interviewEmails'
import { zoomConfigured } from '../../lib/zoom'
import { merge, fieldsFor } from '../../lib/applicantTemplates'
import { MAX_APPLICANTS, sleep, applicantsById, readIds, nameOf } from '../../lib/applicantSend'

// Admin > New Applications: emails one or more applicants a message plus
// interview times they can book (see /interview and /api/interview-book).
// POST { k, ids: [..] (or id), subject, message, slots: [ISO], duration, zoom, preview? }
//   message and subject may use merge fields ({first_name}, {business}, ...),
//   filled in per applicant. Everyone gets the same times; whoever books a
//   time first takes it, and it disappears from the others' booking pages.
//   preview: true -> { html, subject } for the first applicant, nothing saved or sent
// Otherwise, per applicant: creates the invite (replacing an unbooked one),
// marks the application "interview", sends the email and logs it. A failed
// email keeps the invite. Returns { results: [{ id, name, emailed, error? }] }.

const DURATIONS = [15, 20, 30, 45, 60]

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store')
  // GET: tells the admin card whether bookings get their own Zoom meeting.
  if (req.method === 'GET') return res.status(200).json({ zoom: zoomConfigured() })
  if (req.method !== 'POST') { res.setHeader('Allow', 'GET, POST'); return res.status(405).json({ error: 'method-not-allowed' }) }
  const body = req.body || {}
  const { k, message, subject, slots, duration, zoom, preview } = body

  const ids = readIds(body)
  const msg = typeof message === 'string' ? message.trim() : ''
  const subj = typeof subject === 'string' ? subject.trim() : ''
  const dur = DURATIONS.includes(Number(duration)) ? Number(duration) : 30
  const zoomUrl = zoomConfigured() ? '' : typeof zoom === 'string' ? zoom.trim() : ''
  const times = Array.isArray(slots) ? slots.map(s => new Date(s)).filter(d => !isNaN(d)) : []
  if (!ids) return res.status(400).json({ error: 'bad-request', message: 'Pick who to email.' })
  if (ids.length > MAX_APPLICANTS) return res.status(400).json({ error: 'too-many', message: `Email up to ${MAX_APPLICANTS} at a time.` })
  if (!msg || msg.length > 5000) return res.status(400).json({ error: 'bad-request', message: 'Write a message first.' })
  if (subj.length > 200) return res.status(400).json({ error: 'bad-subject', message: 'Keep the subject under 200 characters.' })
  if (!times.length || times.length > 8 || times.length !== slots.length) return res.status(400).json({ error: 'bad-slots', message: 'Add 1 to 8 times.' })
  if (times.some(d => d.getTime() < Date.now())) return res.status(400).json({ error: 'slot-in-past', message: 'One of the times is in the past.' })
  if (zoomUrl && (!/^https:\/\//i.test(zoomUrl) || zoomUrl.length > 500)) return res.status(400).json({ error: 'bad-zoom', message: 'The Zoom link should start with https://' })
  if (!(await adminKeyOk(k))) { await sleep(800); return res.status(401).json({ error: 'bad-key' }) }

  const iso = [...new Set(times.map(d => d.toISOString()))].sort()
  let rows
  try { rows = await applicantsById(k, ids) } catch (e) { console.error('intake list failed', e.message); return res.status(500).json({ error: 'failed' }) }
  if (!rows.length) return res.status(404).json({ error: 'not-found', message: 'Those applications are gone.' })

  if (preview) {
    const r = rows[0]
    const mail = nextStepsEmail({ message: merge(msg, fieldsFor(r)), subject: merge(subj, fieldsFor(r)), slots: iso, duration: dur, token: 'preview' })
    return res.status(200).json({ ok: true, subject: mail.subject, html: mail.html, for: nameOf(r) })
  }
  if (!process.env.RESEND_API_KEY) return res.status(503).json({ error: 'not-configured' })

  const results = []
  for (const [n, r] of rows.entries()) {
    if (n > 0) await sleep(600) // Resend allows about 2 requests a second
    const { data: inv, error } = await supabase.rpc('admin_intake_invite', { k, row_id: r.id, p_slots: iso, p_duration: dur, p_zoom: zoomUrl || null })
    if (error) {
      const code = ['already-booked', 'not-found', 'slot-in-past', 'no-slots'].find(c => error.message.includes(c))
      if (!code) console.error('intake invite failed', error.message)
      results.push({ id: r.id, name: nameOf(r), emailed: false, error: code || 'failed' })
      continue
    }
    const f = fieldsFor(r)
    const mail = nextStepsEmail({ message: merge(msg, f), subject: merge(subj, f), slots: iso, duration: dur, token: inv.token })
    const emailed = await sendOne({ from: FROM(), to: [inv.email], reply_to: REPLY_TO(), subject: mail.subject, html: mail.html, text: mail.text }, 'next-steps email')
    await supabase.rpc('admin_intake_log', { k, row_id: r.id, p_kind: 'email_next_steps', p_detail: `${iso.length} time${iso.length === 1 ? '' : 's'} offered`, p_ok: emailed })
    results.push({ id: r.id, name: nameOf(r), emailed })
  }
  // Older admin pages read `emailed` for a single applicant.
  return res.status(200).json({ ok: true, results, emailed: results.every(x => x.emailed) })
}

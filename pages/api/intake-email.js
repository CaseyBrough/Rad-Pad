import { supabase } from '../../lib/supabase'
import { adminKeyOk, FROM, REPLY_TO } from '../../lib/resend'
import { sendOne } from '../../lib/sendOne'
import { followUpEmail } from '../../lib/emails/interviewEmails'
import { interviewUrl } from '../../lib/interview'
import { merge, fieldsFor, usesBookingLink } from '../../lib/applicantTemplates'
import { MAX_APPLICANTS, sleep, applicantsById, latestInvites, readIds, nameOf } from '../../lib/applicantSend'

// Admin > New Applications: a branded follow-up email to one or more applicants.
// POST { k, ids: [..], subject, message, preview? }
//   Merge fields ({first_name}, {business}, {booking_link}, ...) are filled in
//   per applicant. {booking_link} needs times already sent and not yet booked;
//   anyone without that is refused up front so nobody gets a blank link, and
//   the email then also gets a "Pick a time" button.
//   preview: true -> { html, subject, for } for the first applicant, nothing sent
// Each send is logged on the application ("email_follow_up").
// Returns { results: [{ id, name, emailed }] }.

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store')
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return res.status(405).json({ error: 'method-not-allowed' }) }
  const body = req.body || {}
  const { k, subject, message, preview } = body

  const ids = readIds(body)
  const msg = typeof message === 'string' ? message.trim() : ''
  const subj = typeof subject === 'string' ? subject.trim() : ''
  if (!ids) return res.status(400).json({ error: 'bad-request', message: 'Pick who to email.' })
  if (ids.length > MAX_APPLICANTS) return res.status(400).json({ error: 'too-many', message: `Email up to ${MAX_APPLICANTS} at a time.` })
  if (!subj || subj.length > 200) return res.status(400).json({ error: 'bad-subject', message: 'Add a subject (under 200 characters).' })
  if (!msg || msg.length > 5000) return res.status(400).json({ error: 'bad-request', message: 'Write a message first.' })
  if (!(await adminKeyOk(k))) { await sleep(800); return res.status(401).json({ error: 'bad-key' }) }

  let rows, invites
  try { [rows, invites] = await Promise.all([applicantsById(k, ids), latestInvites(k)]) } catch (e) { console.error('intake lookup failed', e.message); return res.status(500).json({ error: 'failed' }) }
  if (!rows.length) return res.status(404).json({ error: 'not-found', message: 'Those applications are gone.' })

  const wantsLink = usesBookingLink(msg) || usesBookingLink(subj)
  const linkFor = r => {
    const inv = invites[r.id]
    return inv && !inv.booked_at ? interviewUrl(inv.token) : ''
  }
  if (wantsLink) {
    const missing = rows.filter(r => !linkFor(r)).map(nameOf)
    if (missing.length) {
      return res.status(400).json({ error: 'no-booking-link', message: `{booking_link} only works for people you’ve sent times who haven’t booked yet. Not for: ${missing.join(', ')}.` })
    }
  }

  const render = r => {
    const url = wantsLink ? linkFor(r) : ''
    const f = fieldsFor(r, url)
    return followUpEmail({ subject: merge(subj, f), message: merge(msg, f), bookingUrl: url })
  }

  if (preview) {
    const mail = render(rows[0])
    return res.status(200).json({ ok: true, subject: mail.subject, html: mail.html, for: nameOf(rows[0]) })
  }
  if (!process.env.RESEND_API_KEY) return res.status(503).json({ error: 'not-configured' })

  const results = []
  for (const [n, r] of rows.entries()) {
    if (n > 0) await sleep(600) // Resend allows about 2 requests a second
    const mail = render(r)
    const emailed = await sendOne({ from: FROM(), to: [r.email], reply_to: REPLY_TO(), subject: mail.subject, html: mail.html, text: mail.text }, 'applicant follow-up')
    await supabase.rpc('admin_intake_log', { k, row_id: r.id, p_kind: 'email_follow_up', p_detail: mail.subject, p_ok: emailed })
    results.push({ id: r.id, name: nameOf(r), emailed })
  }
  return res.status(200).json({ ok: true, results })
}

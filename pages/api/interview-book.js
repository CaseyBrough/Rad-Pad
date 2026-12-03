import { supabase } from '../../lib/supabase'
import { FROM, REPLY_TO } from '../../lib/resend'
import { sendOne } from '../../lib/sendOne'
import { interviewIcs } from '../../lib/interview'
import { zoomConfigured, createInterviewMeeting } from '../../lib/zoom'
import { interviewBookedEmail, interviewBookedAlertEmail } from '../../lib/emails/interviewEmails'

// Public: an applicant books one of the interview times they were offered.
// POST { t: token, slot: ISO }. The database checks the token, the time and
// that nobody else took it. Then both sides get an email with a calendar
// invite (team: INTAKE_NOTIFY_TO). A failed email never undoes the booking.
// When Zoom is connected (lib/zoom.js), a private meeting with a passcode and
// waiting room is created for this booking and replaces any manual link.

const MAX_PER_HOUR = 20
const hits = new Map()
function tooMany(ip) {
  const now = Date.now()
  const list = (hits.get(ip) || []).filter(t => now - t < 3600 * 1000)
  if (list.length >= MAX_PER_HOUR) { hits.set(ip, list); return true }
  list.push(now)
  hits.set(ip, list)
  return false
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store')
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return res.status(405).json({ error: 'method-not-allowed' }) }
  const ip = String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'unknown').split(',')[0].trim()
  if (tooMany(ip)) return res.status(429).json({ error: 'too-many' })

  const { t, slot } = req.body || {}
  const when = new Date(slot)
  if (typeof t !== 'string' || t.length < 20 || t.length > 100 || isNaN(when)) return res.status(400).json({ error: 'bad-request' })

  const { data: b, error } = await supabase.rpc('interview_book', { p_token: t, p_slot: when.toISOString() })
  if (error) {
    const code = ['already-booked', 'not-offered', 'too-late', 'slot-taken', 'not-found'].find(c => error.message.includes(c))
    if (code) return res.status(409).json({ error: code })
    console.error('interview book failed', error.message)
    return res.status(500).json({ error: 'failed' })
  }

  const name = `${b.first_name || ''} ${b.last_name || ''}`.trim()

  if (zoomConfigured()) {
    try {
      const m = await createInterviewMeeting({
        topic: `The Rad Pad interview: ${name}`,
        startIso: b.booked_at,
        durationMin: b.duration_min,
        agenda: b.business_name ? `Applicant: ${name} (${b.business_name})` : `Applicant: ${name}`,
      })
      await supabase.rpc('interview_set_meeting', { p_token: t, p_meeting_id: m.id, p_join_url: m.join_url })
      b.zoom_url = m.join_url
      b.zoom_password = m.password
    } catch (e) {
      console.error('zoom meeting failed', e && e.message)
      await supabase.rpc('interview_set_meeting', { p_token: t, p_meeting_id: null, p_join_url: null })
      b.zoom_url = null
      b.zoom_failed = true
    }
  }
  const ics = title => [{ filename: 'rad-pad-call.ics', content: Buffer.from(interviewIcs({ token: t, ...b, title })).toString('base64') }]
  const team = (process.env.INTAKE_NOTIFY_TO || '').split(',').map(s => s.trim()).filter(Boolean)

  const mine = interviewBookedEmail(b)
  const alert = interviewBookedAlertEmail(b)
  const [okMine, okTeam] = await Promise.all([
    sendOne({ from: FROM(), to: [b.email], reply_to: REPLY_TO(), subject: mine.subject, html: mine.html, text: mine.text, attachments: ics('The Rad Pad call') }, 'interview confirmation'),
    team.length
      ? sendOne({ from: FROM(), to: team, reply_to: b.email, subject: alert.subject, html: alert.html, text: alert.text, attachments: ics(`Rad Pad interview: ${name}`) }, 'interview alert')
      : Promise.resolve(false),
  ])
  await Promise.all([
    supabase.rpc('interview_log_email', { p_token: t, p_kind: 'email_booking_confirmation', p_ok: okMine }),
    supabase.rpc('interview_log_email', { p_token: t, p_kind: 'email_booking_alert', p_ok: okTeam }),
  ])
  return res.status(200).json({ ok: true, booked_at: b.booked_at, zoom_url: b.zoom_url, zoom_password: b.zoom_password || '', emailed: okMine })
}

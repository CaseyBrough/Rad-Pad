import { supabase } from '../../lib/supabase'
import { adminKeyOk, sendBatch, FROM, REPLY_TO } from '../../lib/resend'
import { announcementEmail } from '../../lib/emails/memberEmails'
import { OCCASIONS, HOLIDAYS } from '../../lib/occasions.js'
import { runBlast, renderFor } from '../../lib/blastSend'

// Member email blasts from the Announcements tab. POST { k, mode, ... }.
//   send (default)  save the send + one row per login-list email, send today's batch;
//                   the daily cron sends the rest (max 55 blast emails a day)
//   test            one email to the reply-to address
//   retry           resend only the rows that failed (within today's cap)
//   cancel          stop a send; nothing more goes out for it
//   status          per-send counts for the admin list
// Failed rows are never resent by the cron: they wait for Retry.
// A body of only { k, message } is a plain send, so an older admin tab still works.

// A blast that falls back to one-by-one sends can take ~20s.
export const config = { maxDuration: 60 }

const sleep = ms => new Promise(r => setTimeout(r, ms))
const str = v => (typeof v === 'string' ? v.trim() : '')

// Checks the fields of a send or test. Returns the clean fields or null.
function cleanFields(body) {
  const occasion = str(body.occasion) || 'plain'
  if (!OCCASIONS.some(o => o.key === occasion)) return null
  const message = str(body.message)
  if (!message || message.length > 5000) return null
  const holiday = occasion === 'holiday' ? str(body.holiday) : null
  if (occasion === 'holiday' && !HOLIDAYS.some(h => h.key === holiday)) return null
  const subject = occasion === 'plain' ? announcementEmail({ message }).subject : str(body.subject)
  if (!subject || subject.length > 200) return null
  let button = occasion === 'plain' ? 'hub' : str(body.button) || 'hub'
  if (!['rsvp', 'hub'].includes(button)) return null
  let event = null
  if (button === 'rsvp') {
    const e = body.event
    if (!e || typeof e !== 'object' || !str(e.title)) return null
    event = { title: str(e.title).slice(0, 200), event_date: str(e.event_date).slice(0, 20), time: str(e.time).slice(0, 40) }
  }
  return { occasion, holiday, subject, message, button, event }
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store')
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return res.status(405).json({ error: 'method-not-allowed' }) }
  const body = req.body || {}
  const { k } = body
  const mode = body.mode || 'send'
  if (!['send', 'test', 'retry', 'cancel', 'status'].includes(mode)) return res.status(400).json({ error: 'bad-request' })

  const fields = mode === 'send' || mode === 'test' ? cleanFields(body) : null
  if ((mode === 'send' || mode === 'test') && !fields) return res.status(400).json({ error: 'bad-request' })
  if ((mode === 'retry' || mode === 'cancel') && typeof body.sendId !== 'string') return res.status(400).json({ error: 'bad-request' })

  if (!(await adminKeyOk(k))) { await sleep(800); return res.status(401).json({ error: 'bad-key' }) }

  if (mode === 'status') {
    const { data, error } = await supabase.rpc('admin_blast_status', { k })
    if (error) return res.status(500).json({ error: error.message })
    return res.status(200).json(data)
  }

  if (mode === 'cancel') {
    const { error } = await supabase.rpc('admin_blast_cancel', { k, p_send: body.sendId })
    if (error) return res.status(500).json({ error: error.message })
    return res.status(200).json({ ok: true })
  }

  if (!process.env.RESEND_API_KEY) return res.status(503).json({ error: 'not-configured' })

  if (mode === 'test') {
    const mail = renderFor(fields, '')
    const out = await sendBatch([{ from: FROM(), to: [REPLY_TO()], reply_to: REPLY_TO(), subject: `[Test] ${mail.subject}`, html: mail.html, text: mail.text }])
    if (!out.ok) return res.status(502).json({ error: 'resend', detail: out.error })
    return res.status(200).json({ ok: true, to: REPLY_TO() })
  }

  if (mode === 'retry') {
    const out = await runBlast({ k, sendId: body.sendId, scheduled: false, onlyFailed: true })
    if (out.error && !out.sent) return res.status(502).json({ error: 'resend', detail: out.error, sent: out.sent, failed: out.failed })
    return res.status(200).json({ ok: true, sent: out.sent, failed: out.failed })
  }

  // send
  const announcementId = typeof body.announcementId === 'string' ? body.announcementId : null
  const { data: created, error: createError } = await supabase.rpc('admin_blast_create', {
    k, p_announcement: announcementId, p_occasion: fields.occasion, p_holiday: fields.holiday,
    p_subject: fields.subject, p_message: fields.message, p_button: fields.button, p_event: fields.event,
  })
  if (createError || !created?.id) return res.status(500).json({ error: createError?.message || 'create-failed' })
  const out = await runBlast({ k, sendId: created.id, scheduled: false })
  const queued = created.total - out.sent - out.failed
  if (out.error && !out.sent) return res.status(502).json({ error: 'resend', detail: out.error, sendId: created.id, total: created.total, sent: 0, queued, failed: out.failed })
  return res.status(200).json({ ok: true, sendId: created.id, total: created.total, sent: out.sent, queued, failed: out.failed })
}

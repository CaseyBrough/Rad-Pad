import { adminKeyOk, sendBatch, FROM, REPLY_TO } from '../../lib/resend'
import { buildDigest, sinceDaysFor } from '../../lib/digest'
import { runBlast } from '../../lib/blastSend'
import { supabase } from '../../lib/supabase'

// The member digest. POST { k, action, ... }
//   state    the schedule: { enabled, every_days, next_date, intro, today, last_sent }
//   save     { enabled?, every_days?, next_date?, intro? } updates the schedule
//   skip     moves the next send on by one cycle
//   preview  { intro? } returns { subject, html, stats, quiet }
//   test     { intro?, to } sends one copy to `to`
//   send     { intro? } sends it now: creates a digest send for the login list
//            and sends today's batch; the daily cron sends the rest (55/day cap)
// The daily cron (/api/cron/reminders) sends it by itself on the scheduled day.

export const config = { maxDuration: 60 }

const EMAIL_RE = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const sleep = ms => new Promise(r => setTimeout(r, ms))
const ACTIONS = ['state', 'save', 'skip', 'preview', 'test', 'send']

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store')
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return res.status(405).json({ error: 'method-not-allowed' }) }
  const { k, action, intro, to } = req.body || {}
  if (!ACTIONS.includes(action) || (intro != null && (typeof intro !== 'string' || intro.length > 3000))) return res.status(400).json({ error: 'bad-request' })
  if (!(await adminKeyOk(k))) { await sleep(800); return res.status(401).json({ error: 'bad-key' }) }

  const { data: state, error: stateError } = await supabase.rpc('admin_digest_state', { k })
  if (stateError) return res.status(500).json({ error: stateError.message })
  if (action === 'state') return res.status(200).json(state)

  if (action === 'save') {
    const b = req.body
    const enabled = typeof b.enabled === 'boolean' ? b.enabled : null
    const every = b.every_days == null ? null : Number(b.every_days)
    if (every != null && !(Number.isInteger(every) && every >= 7 && every <= 60)) return res.status(400).json({ error: 'bad-request' })
    if (b.next_date != null && !(typeof b.next_date === 'string' && DATE_RE.test(b.next_date))) return res.status(400).json({ error: 'bad-request' })
    const { data, error } = await supabase.rpc('admin_digest_set', { k, p_enabled: enabled, p_every_days: every, p_next_date: b.next_date || null, p_intro: typeof intro === 'string' ? intro : state?.intro || '' })
    return error ? res.status(500).json({ error: error.message }) : res.status(200).json(data)
  }

  if (action === 'skip') {
    const base = state?.next_date && state.next_date > state.today ? state.next_date : state.today
    const [y, m, d] = base.split('-').map(Number)
    const next = new Date(Date.UTC(y, m - 1, d + (state.every_days || 14))).toISOString().slice(0, 10)
    const { data, error } = await supabase.rpc('admin_digest_set', { k, p_enabled: null, p_every_days: null, p_next_date: next, p_intro: state?.intro || '' })
    return error ? res.status(500).json({ error: error.message }) : res.status(200).json(data)
  }

  const note = typeof intro === 'string' ? intro : state?.intro || ''
  const mail = await buildDigest(k, note, sinceDaysFor(state))
  if (action === 'preview') return res.status(200).json({ subject: mail.subject, html: mail.html, stats: mail.stats, quiet: mail.quiet })
  if (!process.env.RESEND_API_KEY) return res.status(503).json({ error: 'not-configured' })

  if (action === 'test') {
    if (typeof to !== 'string' || !EMAIL_RE.test(to.trim())) return res.status(400).json({ error: 'bad-recipient' })
    const out = await sendBatch([{ from: FROM(), to: [to.trim()], reply_to: REPLY_TO(), subject: `[Test] ${mail.subject}`, html: mail.html, text: mail.text }])
    return out.ok ? res.status(200).json({ ok: true, sent: 1 }) : res.status(502).json({ error: 'resend', detail: out.error })
  }

  // send now
  const { data: created, error: createError } = await supabase.rpc('digest_send_create', { k, p_subject: mail.subject, p_html: mail.html, p_text: mail.text })
  if (createError || !created?.id) return res.status(500).json({ error: createError?.message || 'create-failed' })
  const out = await runBlast({ k, sendId: created.id, scheduled: false })
  const queued = created.total - out.sent - out.failed
  if (out.error && !out.sent) return res.status(502).json({ error: 'resend', detail: out.error, sendId: created.id, total: created.total, sent: 0, queued, failed: out.failed })
  return res.status(200).json({ ok: true, sendId: created.id, total: created.total, sent: out.sent, queued, failed: out.failed })
}

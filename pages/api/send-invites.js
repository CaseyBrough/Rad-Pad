import { adminKeyOk, loginList, sendBatch, FROM, REPLY_TO, firstName } from '../../lib/resend'
import { hubInviteEmail } from '../../lib/emails/memberEmails'
import { supabase } from '../../lib/supabase'

// Sends the "your hub is ready" invite to chosen people on the login list.
// POST { k, emails: [..] } (max 25 per call; the admin sends in chunks).
// Only addresses already on the login list are mailed.

const MAX = 25
const sleep = ms => new Promise(r => setTimeout(r, ms))

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store')
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return res.status(405).json({ error: 'method-not-allowed' }) }
  const { k, emails } = req.body || {}
  if (!Array.isArray(emails) || emails.length === 0 || emails.length > MAX) return res.status(400).json({ error: 'bad-request' })
  if (!(await adminKeyOk(k))) { await sleep(800); return res.status(401).json({ error: 'bad-key' }) }
  if (!process.env.RESEND_API_KEY) return res.status(503).json({ error: 'not-configured' })

  const list = await loginList(k)
  const byEmail = new Map(list.map(r => [String(r.email).toLowerCase(), r]))
  const targets = [...new Set(emails.map(e => String(e).trim().toLowerCase()))].map(e => byEmail.get(e)).filter(Boolean)
  if (!targets.length) return res.status(400).json({ error: 'not-on-list' })

  const { data: recRows } = await supabase.rpc('admin_rows', { k, p_table: 'recordings' })
  const recordings = Array.isArray(recRows) ? recRows.length : null

  const messages = targets.map(r => {
    const mail = hubInviteEmail({ first: firstName(r.name), recordings })
    return { from: FROM(), to: [r.email], reply_to: REPLY_TO(), subject: mail.subject, html: mail.html, text: mail.text }
  })
  const sent = await sendBatch(messages)
  if (!sent.ok) return res.status(502).json({ error: 'resend', detail: sent.error })

  await supabase.rpc('admin_mark_invited', { k, emails: targets.map(r => r.email) })
  return res.status(200).json({ ok: true, sent: targets.length })
}

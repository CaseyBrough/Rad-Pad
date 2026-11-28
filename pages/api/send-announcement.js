import { adminKeyOk, loginList, sendBatch, FROM, REPLY_TO } from '../../lib/resend'
import { announcementEmail } from '../../lib/emails/memberEmails'

// Emails an announcement to everyone on the login list, in batches of 100.
// POST { k, message }. The message is the same text posted to the bulletin board.

const sleep = ms => new Promise(r => setTimeout(r, ms))

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store')
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return res.status(405).json({ error: 'method-not-allowed' }) }
  const { k, message } = req.body || {}
  if (typeof message !== 'string' || !message.trim() || message.length > 5000) return res.status(400).json({ error: 'bad-request' })
  if (!(await adminKeyOk(k))) { await sleep(800); return res.status(401).json({ error: 'bad-key' }) }
  if (!process.env.RESEND_API_KEY) return res.status(503).json({ error: 'not-configured' })

  const list = await loginList(k)
  const mail = announcementEmail({ message })
  let sent = 0
  for (let i = 0; i < list.length; i += 100) {
    const chunk = list.slice(i, i + 100).map(r => ({ from: FROM(), to: [r.email], reply_to: REPLY_TO(), subject: mail.subject, html: mail.html, text: mail.text }))
    const out = await sendBatch(chunk)
    if (!out.ok) return res.status(502).json({ error: 'resend', detail: out.error, sent })
    sent += chunk.length
  }
  return res.status(200).json({ ok: true, sent })
}

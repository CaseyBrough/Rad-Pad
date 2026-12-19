import { adminKeyOk, FROM, REPLY_TO } from '../../lib/resend'
import { sendOne } from '../../lib/sendOne'
import { paddyEmail } from '../../lib/emails/paddyEmail.js'
import { paddyById, certificateFilename, unboxUrl } from '../../lib/paddies.js'

// Admin > The Paddies: emails one winner their Paddy (or Paddies), certificates attached.
// POST { k, to, name, awards: [{ awardId, detail?, certificate? }], note?, preview? }
//   (or the one-award shape: awardId, detail, certificate at the top level)
//   certificate: the JPEG the admin drew (data URL or bare base64), one per award
//   preview: true -> { subject, html } and nothing is sent
// Someone who won two gets one email with both. The same awards to the same
// address are sent once per 24h (Resend idempotency key), so a double click
// can't send twice. Goes out through sendOne, outside the 55/day blast cap.

export const config = { api: { bodyParser: { sizeLimit: '4mb' } } }

const EMAIL_RE = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/
const MAX_AWARDS = 3
const sleep = ms => new Promise(r => setTimeout(r, ms))
const str = (v, max) => (typeof v === 'string' && v.trim().length <= max ? v.trim() : null)

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store')
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return res.status(405).json({ error: 'method-not-allowed' }) }
  const b = req.body || {}

  const raw = Array.isArray(b.awards) && b.awards.length ? b.awards : [{ awardId: b.awardId, detail: b.detail, certificate: b.certificate }]
  if (raw.length > MAX_AWARDS) return res.status(400).json({ error: 'too-many', message: `Up to ${MAX_AWARDS} awards in one email.` })
  const picks = raw.map(a => ({ award: paddyById(a && a.awardId), detail: a && a.detail == null ? undefined : str(a && a.detail, 120), certificate: a && a.certificate }))
  if (picks.some(p => !p.award)) return res.status(400).json({ error: 'bad-award', message: 'Pick an award.' })
  if (new Set(picks.map(p => p.award.id)).size !== picks.length) return res.status(400).json({ error: 'bad-award', message: 'The same award is in there twice.' })

  const to = str(b.to, 200)
  const name = str(b.name, 80)
  const note = b.note == null ? '' : str(b.note, 1500)
  if (!name) return res.status(400).json({ error: 'bad-name', message: 'Add the winner’s name (under 80 characters).' })
  if (!b.preview && (!to || !EMAIL_RE.test(to))) return res.status(400).json({ error: 'bad-recipient', message: 'That email address doesn’t look right.' })
  if (picks.some(p => p.detail === null) || note === null) return res.status(400).json({ error: 'too-long', message: 'A detail line or the note is too long.' })
  if (!(await adminKeyOk(b.k))) { await sleep(800); return res.status(401).json({ error: 'bad-key' }) }

  const openUrl = unboxUrl(name, picks.map(p => p.award.id))
  const mail = paddyEmail({ awards: picks.map(p => ({ awardId: p.award.id, detail: p.detail })), name, note, openUrl })
  if (b.preview) return res.status(200).json({ ok: true, subject: mail.subject, html: mail.html })
  if (!process.env.RESEND_API_KEY) return res.status(503).json({ error: 'not-configured' })

  const attachments = []
  for (const p of picks) {
    const cert = typeof p.certificate === 'string' ? p.certificate.replace(/^data:image\/jpeg;base64,/, '') : ''
    if (!cert) continue
    if (!/^[A-Za-z0-9+/=]+$/.test(cert) || cert.length > 1_700_000) return res.status(400).json({ error: 'bad-certificate', message: 'A certificate image didn’t come through. Try again.' })
    attachments.push({ filename: certificateFilename(name, p.award), content: cert, content_type: 'image/jpeg' })
  }

  const payload = { from: FROM(), to: [to], reply_to: REPLY_TO(), subject: mail.subject, html: mail.html, text: mail.text }
  if (attachments.length) payload.attachments = attachments
  const ids = picks.map(p => p.award.id).sort().join('+')
  const emailed = await sendOne(payload, 'paddy', { idempotencyKey: `paddy:${ids}:${to.toLowerCase()}` })
  if (!emailed) return res.status(502).json({ error: 'resend', message: 'Resend didn’t accept it. Nothing went out.' })
  return res.status(200).json({ ok: true, to, awards: picks.map(p => p.award.id) })
}

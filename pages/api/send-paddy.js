import { adminKeyOk, FROM, REPLY_TO } from '../../lib/resend'
import { sendOne } from '../../lib/sendOne'
import { paddyEmail } from '../../lib/emails/paddyEmail.js'
import { paddyById, certificateFilename } from '../../lib/paddies.js'

// Admin > The Paddies: emails one winner their Paddy, certificate attached.
// POST { k, to, name, awardId, detail?, note?, certificate?, preview? }
//   certificate: the JPEG the admin drew (data URL or bare base64), attached as a file
//   preview: true -> { subject, html } and nothing is sent
// One winner per call. The same award to the same address is sent once per 24h
// (Resend idempotency key), so a double click can't send it twice.
// Goes out through sendOne, outside the 55/day blast cap.

export const config = { api: { bodyParser: { sizeLimit: '4mb' } } }

const EMAIL_RE = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/
const sleep = ms => new Promise(r => setTimeout(r, ms))
const str = (v, max) => (typeof v === 'string' && v.trim().length <= max ? v.trim() : null)

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store')
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return res.status(405).json({ error: 'method-not-allowed' }) }
  const b = req.body || {}

  const award = paddyById(b.awardId)
  const to = str(b.to, 200)
  const name = str(b.name, 80)
  const detail = b.detail == null ? undefined : str(b.detail, 120)
  const note = b.note == null ? '' : str(b.note, 1500)
  if (!award) return res.status(400).json({ error: 'bad-award', message: 'Pick an award.' })
  if (!name) return res.status(400).json({ error: 'bad-name', message: 'Add the winner’s name (under 80 characters).' })
  if (!b.preview && (!to || !EMAIL_RE.test(to))) return res.status(400).json({ error: 'bad-recipient', message: 'That email address doesn’t look right.' })
  if (detail === null || note === null) return res.status(400).json({ error: 'too-long', message: 'The detail line or note is too long.' })
  if (!(await adminKeyOk(b.k))) { await sleep(800); return res.status(401).json({ error: 'bad-key' }) }

  const mail = paddyEmail({ awardId: award.id, name, detail, note })
  if (b.preview) return res.status(200).json({ ok: true, subject: mail.subject, html: mail.html })
  if (!process.env.RESEND_API_KEY) return res.status(503).json({ error: 'not-configured' })

  const payload = { from: FROM(), to: [to], reply_to: REPLY_TO(), subject: mail.subject, html: mail.html, text: mail.text }
  const cert = typeof b.certificate === 'string' ? b.certificate.replace(/^data:image\/jpeg;base64,/, '') : ''
  if (cert) {
    if (!/^[A-Za-z0-9+/=]+$/.test(cert) || cert.length > 3_500_000) return res.status(400).json({ error: 'bad-certificate', message: 'The certificate image didn’t come through. Try again.' })
    payload.attachments = [{ filename: certificateFilename(name, award), content: cert, content_type: 'image/jpeg' }]
  }

  const emailed = await sendOne(payload, 'paddy', { idempotencyKey: `paddy:${award.id}:${to.toLowerCase()}` })
  if (!emailed) return res.status(502).json({ error: 'resend', message: 'Resend didn’t accept it. Nothing went out.' })
  return res.status(200).json({ ok: true, to, award: award.id })
}

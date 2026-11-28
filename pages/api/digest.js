import { adminKeyOk, loginList, sendBatch, FROM, REPLY_TO } from '../../lib/resend'
import { buildDigest } from '../../lib/digest'
import { supabase } from '../../lib/supabase'

// The weekly digest. POST { k, action: 'preview' | 'test' | 'send', intro?, to? }
//   preview  returns { subject, html, stats }
//   test     sends one copy to `to`
//   send     sends to everyone on the login list and records the date

const EMAIL_RE = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/
const sleep = ms => new Promise(r => setTimeout(r, ms))

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store')
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return res.status(405).json({ error: 'method-not-allowed' }) }
  const { k, action, intro, to } = req.body || {}
  if (!['preview', 'test', 'send'].includes(action) || (intro != null && (typeof intro !== 'string' || intro.length > 3000))) return res.status(400).json({ error: 'bad-request' })
  if (!(await adminKeyOk(k))) { await sleep(800); return res.status(401).json({ error: 'bad-key' }) }

  const mail = await buildDigest(k, intro || '')
  if (action === 'preview') return res.status(200).json({ subject: mail.subject, html: mail.html, stats: mail.stats })
  if (!process.env.RESEND_API_KEY) return res.status(503).json({ error: 'not-configured' })

  const msg = r => ({ from: FROM(), to: [r], reply_to: REPLY_TO(), subject: mail.subject, html: mail.html, text: mail.text })
  if (action === 'test') {
    if (typeof to !== 'string' || !EMAIL_RE.test(to.trim())) return res.status(400).json({ error: 'bad-recipient' })
    const out = await sendBatch([msg(to.trim())])
    return out.ok ? res.status(200).json({ ok: true, sent: 1 }) : res.status(502).json({ error: 'resend', detail: out.error })
  }

  const list = await loginList(k)
  let sent = 0
  for (let i = 0; i < list.length; i += 100) {
    const out = await sendBatch(list.slice(i, i + 100).map(r => msg(r.email)))
    if (!out.ok) return res.status(502).json({ error: 'resend', detail: out.error, sent })
    sent += Math.min(100, list.length - i)
  }
  await supabase.rpc('admin_write', { k, p_table: 'site_settings', p_op: 'upsert', p_data: [{ key: 'digest_last_sent', value: new Date().toISOString() }] })
  return res.status(200).json({ ok: true, sent })
}

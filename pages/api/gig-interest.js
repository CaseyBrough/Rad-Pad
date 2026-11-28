import { memberFromRequest } from '../../lib/memberAuth'
import { supabase } from '../../lib/supabase'
import { sendBatch, FROM, firstName } from '../../lib/resend'
import { gigInterestEmail } from '../../lib/emails/memberEmails'

// "I'm interested" on a gig: emails the poster with the member's name, note and
// email (as reply-to). Nobody's address is shown on the board itself.
export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store')
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return res.status(405).json({ error: 'method-not-allowed' }) }
  const member = await memberFromRequest(req)
  if (!member) return res.status(401).json({ error: 'sign-in' })
  const { gig_id, note } = req.body || {}
  if (typeof gig_id !== 'string' || (note != null && (typeof note !== 'string' || note.length > 1000))) return res.status(400).json({ error: 'bad-request' })
  if (!process.env.CRON_SECRET || !process.env.RESEND_API_KEY) return res.status(503).json({ error: 'not-configured' })

  const { data: c, error } = await supabase.rpc('gig_contact', { k: process.env.CRON_SECRET, p_gig: gig_id, p_from: member.email })
  if (error) {
    const code = ['already', 'not-open', 'own-gig', 'not-member'].find(x => error.message.includes(x)) || 'failed'
    return res.status(409).json({ error: code })
  }
  const mail = gigInterestEmail({ toFirst: firstName(c.to_name), fromName: c.from_name || member.email, fromEmail: member.email, title: c.title, kind: c.kind, note: note || '' })
  const out = await sendBatch([{ from: FROM(), to: [c.to], reply_to: member.email, subject: mail.subject, html: mail.html, text: mail.text }])
  if (!out.ok) return res.status(502).json({ error: 'resend', detail: out.error })
  return res.status(200).json({ ok: true })
}

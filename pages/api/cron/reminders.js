import { supabase } from '../../../lib/supabase'
import { sendBatch, FROM, REPLY_TO, firstName } from '../../../lib/resend'
import { callReminderEmail } from '../../../lib/emails/memberEmails'

// Daily (vercel.json crons): emails members who said "I'm in" for a call today.
// Vercel sends "Authorization: Bearer <CRON_SECRET>"; the same secret is checked
// again in the database (admin_keys row 'cron').

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store')
  const secret = process.env.CRON_SECRET
  if (!secret || req.headers.authorization !== `Bearer ${secret}`) return res.status(401).json({ error: 'unauthorized' })

  // The weekly call template keeps the next few weeks on the Calendar.
  const { data: weekly, error: weeklyError } = await supabase.rpc('cron_weekly_calls', { k: secret })

  const { data: due, error } = await supabase.rpc('reminder_due', { k: secret })
  if (error) return res.status(500).json({ error: error.message })

  const results = []
  for (const item of due || []) {
    const ev = item.event
    const going = item.going || []
    if (going.length) {
      const messages = going.map(g => {
        const mail = callReminderEmail({ first: firstName(g.name), event: ev, topics: item.topics || [], going: going.length })
        return { from: FROM(), to: [g.email], reply_to: REPLY_TO(), subject: mail.subject, html: mail.html, text: mail.text }
      })
      const out = await sendBatch(messages)
      if (!out.ok) { results.push({ event: ev.id, error: out.error }); continue }
    }
    await supabase.rpc('reminder_mark', { k: secret, p_event: ev.id })
    results.push({ event: ev.id, sent: going.length })
  }
  return res.status(200).json({ ok: true, results, weekly: weeklyError ? { error: weeklyError.message } : weekly })
}

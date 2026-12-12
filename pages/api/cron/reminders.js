import { supabase } from '../../../lib/supabase'
import { sendBatch, FROM, REPLY_TO, firstName } from '../../../lib/resend'
import { callReminderEmail } from '../../../lib/emails/memberEmails'
import { runBlast } from '../../../lib/blastSend'
import { buildDigest, sinceDaysFor } from '../../../lib/digest'

// Blast batches can fall back to one-by-one sends (~20s).
export const config = { maxDuration: 60 }

// Daily (vercel.json crons): emails members who said "I'm in" for a call today.
// Vercel sends "Authorization: Bearer <CRON_SECRET>"; the same secret is checked
// again in the database (admin_keys row 'cron').

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store')
  const secret = process.env.CRON_SECRET
  if (!secret || req.headers.authorization !== `Bearer ${secret}`) return res.status(401).json({ error: 'unauthorized' })

  // The weekly call template keeps the next few weeks on the Calendar.
  const { data: weekly, error: weeklyError } = await supabase.rpc('cron_weekly_calls', { k: secret })

  // A reminders error is reported but never stops the blast batches below.
  const { data: due, error } = await supabase.rpc('reminder_due', { k: secret })
  const results = error ? [{ error: error.message }] : []
  for (const item of error ? [] : due || []) {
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
  // The member digest, on its scheduled day (admin → Member Email). It becomes
  // a blast, so the loop below sends its first batch within the daily cap. A
  // round with nothing coming up and nothing new is skipped, not sent.
  let digest = null
  try {
    const { data: due, error: dueError } = await supabase.rpc('cron_digest_due', { k: secret })
    if (dueError) digest = { error: dueError.message }
    else if (due) {
      const mail = await buildDigest(secret, due.intro || '', sinceDaysFor(due))
      if (mail.quiet) {
        const { error: skipError } = await supabase.rpc('cron_digest_skip', { k: secret })
        digest = skipError ? { error: skipError.message } : { skipped: 'nothing-new' }
      } else {
        const { data: created, error: createError } = await supabase.rpc('digest_send_create', { k: secret, p_subject: mail.subject, p_html: mail.html, p_text: mail.text })
        digest = createError ? { error: createError.message } : { sendId: created?.id, total: created?.total }
      }
    }
  } catch (e) {
    digest = { error: String(e && e.message || e) }
  }

  // Member email blasts: the next day's batch of any send that still has people
  // to email (the database keeps blasts under 55 emails a day). A blast error
  // never changes the reminders result.
  const blasts = []
  try {
    const { data: due, error: dueError } = await supabase.rpc('blast_due', { k: secret })
    if (dueError) blasts.push({ error: dueError.message })
    for (const sendId of due || []) {
      const out = await runBlast({ k: secret, sendId, scheduled: true })
      blasts.push({ sendId, sent: out.sent, failed: out.failed, ...(out.error ? { error: out.error } : {}) })
    }
  } catch (e) {
    blasts.push({ error: String(e && e.message || e) })
  }

  return res.status(error ? 500 : 200).json({ ok: !error, results, weekly: weeklyError ? { error: weeklyError.message } : weekly, digest, blasts })
}

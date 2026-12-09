// Server-only: sends the next batch of a member email blast.
//   runBlast({ k, sendId, scheduled })  claims rows within today's cap, renders
//     one email per member, sends them through Resend in batches of 100 and
//     records each batch. Never throws for a Resend failure.
//   renderFor(send, first)  the email for one member.
// k is the admin passphrase or the cron secret (the database checks it).

import { supabase } from './supabase'
import { sendBatch, FROM, REPLY_TO, firstName } from './resend'
import { announcementEmail } from './emails/memberEmails'
import { occasionEmail } from './emails/occasionEmails.js'

export function renderFor(send, first) {
  if (send.occasion === 'plain') return announcementEmail({ message: send.message })
  return occasionEmail({ occasion: send.occasion, subject: send.subject, message: send.message, button: send.button, event: send.event, first })
}

export async function runBlast({ k, sendId, scheduled }) {
  const { data: send, error: getError } = await supabase.rpc('blast_get', { k, p_send: sendId })
  if (getError) return { claimed: 0, sent: 0, failed: 0, error: getError.message }
  if (!send) return { claimed: 0, sent: 0, failed: 0, error: 'not-found' }

  const { data: rows, error: claimError } = await supabase.rpc('blast_claim', { k, p_send: sendId, p_scheduled: !!scheduled })
  if (claimError) return { claimed: 0, sent: 0, failed: 0, error: claimError.message }
  const list = Array.isArray(rows) ? rows : []

  let sent = 0, failed = 0, lastError
  for (let i = 0; i < list.length; i += 100) {
    const chunk = list.slice(i, i + 100)
    const messages = chunk.map(r => {
      const mail = renderFor(send, firstName(r.name))
      return { from: FROM(), to: [r.email], reply_to: REPLY_TO(), subject: mail.subject, html: mail.html, text: mail.text }
    })
    const out = await sendBatch(messages)
    const emails = chunk.map(r => r.email)
    const { error: markError } = await supabase.rpc('blast_mark', { k, p_send: sendId, p_emails: emails, p_error: out.ok ? null : String(out.error || 'Resend error') })
    if (out.ok) sent += chunk.length
    else { failed += chunk.length; lastError = out.error }
    if (markError) lastError = markError.message
  }
  return { claimed: list.length, sent, failed, ...(lastError ? { error: lastError } : {}) }
}

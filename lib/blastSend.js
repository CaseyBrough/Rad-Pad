// Server-only: sends the next batch of a member email blast.
//   runBlast({ k, sendId, scheduled, onlyFailed })  claims rows within today's cap, renders
//     one email per member, sends them through Resend in batches of 100 and
//     records each batch. Never throws for a Resend failure.
//   renderFor(send, first)  the email for one member.
// k is the admin passphrase or the cron secret (the database checks it).

import { supabase } from './supabase'
import { sendBatch, FROM, REPLY_TO, firstName } from './resend'
import { announcementEmail } from './emails/memberEmails'
import { occasionEmail } from './emails/occasionEmails.js'
import { batchKey, isValidationFailure } from './blast.js'

export function renderFor(send, first) {
  // The member digest is built once, when the send is created.
  if (send.occasion === 'digest') return { subject: send.subject, html: send.html, text: send.text_body || send.message }
  if (send.occasion === 'plain') return announcementEmail({ message: send.message })
  return occasionEmail({ occasion: send.occasion, subject: send.subject, message: send.message, button: send.button, event: send.event, first })
}

export async function runBlast({ k, sendId, scheduled, onlyFailed = false }) {
  const { data: send, error: getError } = await supabase.rpc('blast_get', { k, p_send: sendId })
  if (getError) return { claimed: 0, sent: 0, failed: 0, error: getError.message }
  if (!send) return { claimed: 0, sent: 0, failed: 0, error: 'not-found' }

  const { data: rows, error: claimError } = await supabase.rpc('blast_claim', { k, p_send: sendId, p_scheduled: !!scheduled, p_only_failed: !!onlyFailed })
  if (claimError) return { claimed: 0, sent: 0, failed: 0, error: claimError.message }
  const list = Array.isArray(rows) ? rows : []

  let sent = 0, failed = 0, lastError
  const toMessage = r => {
    const mail = renderFor(send, firstName(r.name))
    return { from: FROM(), to: [r.email], reply_to: REPLY_TO(), subject: mail.subject, html: mail.html, text: mail.text }
  }
  const mark = async (emails, error) => {
    const { error: markError } = await supabase.rpc('blast_mark', { k, p_send: sendId, p_emails: emails, p_error: error })
    if (markError) lastError = markError.message
  }

  for (let i = 0; i < list.length; i += 100) {
    const chunk = list.slice(i, i + 100)
    const emails = chunk.map(r => r.email)
    const out = await sendBatch(chunk.map(toMessage), { idempotencyKey: batchKey(sendId, emails) })
    if (out.ok) { sent += chunk.length; await mark(emails, null); continue }
    if (!isValidationFailure(out) || chunk.length === 1) {
      failed += chunk.length; lastError = out.error
      await mark(emails, String(out.error || 'Resend error'))
      continue
    }
    // One bad address fails the whole batch: send this chunk one by one so the
    // good addresses still go and only the bad ones wait for Retry.
    for (const r of chunk) {
      await new Promise(done => setTimeout(done, 150)) // Resend allows 10 requests a second
      const one = await sendBatch([toMessage(r)], { idempotencyKey: batchKey(sendId, [r.email]) })
      if (one.ok) { sent += 1; await mark([r.email], null) }
      else { failed += 1; lastError = one.error; await mark([r.email], String(one.error || 'Resend error')) }
    }
  }
  return { claimed: list.length, sent, failed, ...(lastError ? { error: lastError } : {}) }
}

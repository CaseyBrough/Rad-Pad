// Server-only helpers for the admin email routes.
//   adminKeyOk(k)        checks the admin passphrase in the database
//   loginList(k)         the login list (email + name), read with the passphrase
//   sendBatch(messages, { idempotencyKey })  sends up to 100 emails in one Resend call
//
// Env: RESEND_API_KEY, EMAIL_FROM, EMAIL_REPLY_TO, RESEND_API_URL (tests only).

import { supabase } from './supabase'

export const FROM = () => process.env.EMAIL_FROM || 'The Rad Pad <hello@theradpad.org>'
export const REPLY_TO = () => process.env.EMAIL_REPLY_TO || 'hello@theradpad.org'

export async function adminKeyOk(k) {
  if (typeof k !== 'string' || !k) return false
  const { data } = await supabase.rpc('admin_key_ok', { k })
  return data === true
}

export async function loginList(k) {
  const { data, error } = await supabase.rpc('admin_rows', { k, p_table: 'authorized_emails' })
  if (error) throw new Error(error.message)
  return (Array.isArray(data) ? data : []).filter(r => r.email)
}

// options.idempotencyKey: Resend skips a repeat of the same key for 24h.
export async function sendBatch(messages, options = {}) {
  const apiKey = process.env.RESEND_API_KEY
  if (!apiKey) return { ok: false, error: 'not-configured' }
  const url = `${process.env.RESEND_API_URL || 'https://api.resend.com/emails'}/batch`
  const headers = { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' }
  if (options.idempotencyKey) headers['Idempotency-Key'] = options.idempotencyKey
  try {
    const r = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(messages),
    })
    const data = await r.json().catch(() => ({}))
    if (!r.ok) return { ok: false, status: r.status, error: data.message || `Resend returned ${r.status}` }
    return { ok: true, count: Array.isArray(data.data) ? data.data.length : messages.length }
  } catch {
    return { ok: false, error: 'Could not reach Resend.' }
  }
}

export const firstName = name => String(name || '').trim().split(/\s+/)[0] || ''

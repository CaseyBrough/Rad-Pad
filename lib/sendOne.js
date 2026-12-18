// Sends one email through Resend. Never throws. Returns true when Resend accepted it.
// Env: RESEND_API_KEY, RESEND_API_URL (tests only).
// options.idempotencyKey: Resend skips a repeat of the same key for 24h.
export async function sendOne(payload, tag = 'email', options = {}) {
  const apiKey = process.env.RESEND_API_KEY
  if (!apiKey) return false
  const headers = { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' }
  if (options.idempotencyKey) headers['Idempotency-Key'] = options.idempotencyKey
  try {
    const r = await fetch(process.env.RESEND_API_URL || 'https://api.resend.com/emails', {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(8000),
    })
    if (!r.ok) console.error(`${tag} refused`, r.status)
    return r.ok
  } catch (e) {
    console.error(`${tag} failed`, e && e.name)
    return false
  }
}

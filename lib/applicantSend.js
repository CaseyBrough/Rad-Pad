// Server-only helpers for emailing applicants from Admin > New Applications.
// Used by /api/intake-next-steps (interview times) and /api/intake-email (follow-ups).
// These go out one at a time through Resend, outside the member blast cap
// (lib/blast.js keeps 45 a day of Resend's 100 free for emails like these).

import { supabase } from './supabase'
export { MAX_APPLICANTS } from './applicantTemplates'
export const sleep = ms => new Promise(r => setTimeout(r, ms))

// The chosen applications, in the order asked. Missing ids are dropped.
export async function applicantsById(k, ids) {
  const { data, error } = await supabase.rpc('intake_list', { k })
  if (error) throw new Error(error.message)
  const byId = new Map((data || []).map(r => [r.id, r]))
  return ids.map(id => byId.get(id)).filter(Boolean)
}

// { [intake_id]: { token, booked_at, created_at, last_email } } for the latest invite of each.
export async function latestInvites(k) {
  const { data, error } = await supabase.rpc('admin_intake_invites', { k })
  if (error) throw new Error(error.message)
  return data || {}
}

// Accepts { ids: [..] } or the older { id }. Returns a clean, de-duplicated list or null.
export function readIds(body) {
  const raw = Array.isArray(body.ids) ? body.ids : typeof body.id === 'string' ? [body.id] : null
  if (!raw || !raw.length) return null
  const ids = [...new Set(raw.filter(x => typeof x === 'string' && x.length <= 64))]
  return ids.length && ids.length === raw.length ? ids : null
}

export const nameOf = r => `${r.first_name || ''} ${r.last_name || ''}`.trim() || r.email

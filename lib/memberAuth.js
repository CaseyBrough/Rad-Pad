// Server-only: who is calling? Reads the member's Supabase session token from
// the Authorization header, confirms it with Supabase, and checks the login list.
import { supabase } from './supabase'

export async function memberFromRequest(req) {
  const m = String(req.headers.authorization || '').match(/^Bearer (.+)$/)
  if (!m) return null
  const { data, error } = await supabase.auth.getUser(m[1])
  const email = data?.user?.email
  if (error || !email) return null
  const { data: ok } = await supabase.rpc('email_is_authorized', { p_email: email })
  return ok ? { email: email.toLowerCase() } : null
}

// Client helper: the current session token for calling member API routes.
export async function memberAuthHeader() {
  const { data } = await supabase.auth.getSession()
  const token = data?.session?.access_token
  return token ? { Authorization: `Bearer ${token}` } : {}
}

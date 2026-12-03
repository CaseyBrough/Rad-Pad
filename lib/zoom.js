// Creates a private Zoom meeting for each booked interview, so applicants never
// get a standing/personal room link.
//
// Uses a Zoom "Server-to-Server OAuth" app on Casey's Zoom account.
// Env (all three, else Zoom is off and the manual link on the invite is used):
//   ZOOM_ACCOUNT_ID, ZOOM_CLIENT_ID, ZOOM_CLIENT_SECRET
//   ZOOM_USER        optional, host email or "me" (default "me" = the app's owner)
//   ZOOM_API_URL / ZOOM_OAUTH_URL  optional, tests only
// Scope needed on the app: meeting:write:meeting:admin (or meeting:write:admin).

import crypto from 'crypto'

export const zoomConfigured = () =>
  !!(process.env.ZOOM_ACCOUNT_ID && process.env.ZOOM_CLIENT_ID && process.env.ZOOM_CLIENT_SECRET)

let cached = null // { token, exp }

async function accessToken() {
  if (cached && cached.exp > Date.now() + 60000) return cached.token
  const base = process.env.ZOOM_OAUTH_URL || 'https://zoom.us/oauth/token'
  const auth = Buffer.from(`${process.env.ZOOM_CLIENT_ID}:${process.env.ZOOM_CLIENT_SECRET}`).toString('base64')
  const r = await fetch(`${base}?grant_type=account_credentials&account_id=${encodeURIComponent(process.env.ZOOM_ACCOUNT_ID)}`, {
    method: 'POST',
    headers: { Authorization: `Basic ${auth}` },
    signal: AbortSignal.timeout(8000),
  })
  const j = await r.json().catch(() => ({}))
  if (!r.ok || !j.access_token) throw new Error(`zoom-auth ${r.status} ${j.reason || j.error || ''}`.trim())
  cached = { token: j.access_token, exp: Date.now() + (j.expires_in || 3600) * 1000 }
  return cached.token
}

// 10-character passcode: letters and digits Zoom accepts.
function passcode() {
  const abc = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789'
  const bytes = crypto.randomBytes(10)
  return Array.from(bytes, b => abc[b % abc.length]).join('')
}

// -> { id, join_url, password } or throws.
export async function createInterviewMeeting({ topic, startIso, durationMin, agenda }) {
  const token = await accessToken()
  const user = encodeURIComponent(process.env.ZOOM_USER || 'me')
  const api = process.env.ZOOM_API_URL || 'https://api.zoom.us/v2'
  const r = await fetch(`${api}/users/${user}/meetings`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      topic: String(topic).slice(0, 200),
      type: 2, // scheduled, one time
      start_time: new Date(startIso).toISOString().replace(/\.\d{3}Z$/, 'Z'),
      duration: durationMin,
      timezone: 'America/New_York',
      password: passcode(),
      agenda: agenda ? String(agenda).slice(0, 2000) : undefined,
      settings: {
        waiting_room: true,
        join_before_host: false,
        mute_upon_entry: false,
        host_video: true,
        participant_video: true,
        approval_type: 2, // no registration
        auto_recording: 'none',
      },
    }),
    signal: AbortSignal.timeout(10000),
  })
  const j = await r.json().catch(() => ({}))
  if (!r.ok || !j.join_url) throw new Error(`zoom-create ${r.status} ${j.message || ''}`.trim())
  return { id: String(j.id), join_url: j.join_url, password: j.password || '' }
}

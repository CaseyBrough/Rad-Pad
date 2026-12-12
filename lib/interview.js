// Interview invites for applicants (see docs/migrations/2026-12-03-intake-interviews.sql).
// Times are stored as UTC instants. Emails show them in US Eastern; the booking
// page shows them in the applicant's own time zone.

export const SITE = 'https://www.theradpad.org'
export const ZONE = 'America/New_York'

export const interviewUrl = (token, slot) =>
  `${SITE}/interview?t=${encodeURIComponent(token)}${slot ? `&slot=${encodeURIComponent(new Date(slot).toISOString())}` : ''}`

// "Tue, Dec 9 · 2:00 PM EST"
export function formatEastern(iso) {
  const d = new Date(iso)
  const day = new Intl.DateTimeFormat('en-US', { timeZone: ZONE, weekday: 'short', month: 'short', day: 'numeric' }).format(d)
  const time = new Intl.DateTimeFormat('en-US', { timeZone: ZONE, hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }).format(d)
  return `${day} · ${time}`
}

// Same, in whatever zone the viewer's browser is in.
export function formatLocal(iso) {
  const d = new Date(iso)
  const day = new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'short', day: 'numeric' }).format(d)
  const time = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }).format(d)
  return { day, time }
}

const pad = n => String(n).padStart(2, '0')
const icsTime = ms => {
  const d = new Date(ms)
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}00Z`
}
const icsEsc = s => String(s || '').replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/;/g, '\;').replace(/,/g, '\\,')
function fold(line) {
  const out = []
  let rest = line
  while (rest.length > 74) { out.push(rest.slice(0, 74)); rest = ' ' + rest.slice(74) }
  out.push(rest)
  return out.join('\r\n')
}

// One calendar invite for a booked interview.
export function interviewIcs({ token, booked_at, duration_min, zoom_url, zoom_password, title }) {
  const start = new Date(booked_at).getTime()
  const end = start + (duration_min || 30) * 60000
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//The Rad Pad//Interviews//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:interview-${token}@theradpad.org`,
    `DTSTAMP:${icsTime(Date.now())}`,
    `DTSTART:${icsTime(start)}`,
    `DTEND:${icsTime(end)}`,
    `SUMMARY:${icsEsc(title || 'The Rad Pad interview')}`,
    `DESCRIPTION:${icsEsc(zoom_url ? `Join on Zoom: ${zoom_url}${zoom_password ? `\nPasscode: ${zoom_password}` : ''}` : 'The Zoom link will be emailed to you.')}`,
    zoom_url ? `LOCATION:${icsEsc(zoom_url)}` : null,
    zoom_url ? `URL:${zoom_url}` : null,
    'BEGIN:VALARM', 'TRIGGER:-PT15M', 'ACTION:DISPLAY', 'DESCRIPTION:Starting soon', 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR',
  ].filter(Boolean)
  return lines.map(fold).join('\r\n') + '\r\n'
}

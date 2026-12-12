// Email templates for applicants (Admin > New Applications) and their merge fields.
// Saved versions live in intake_email_templates; these are the built-in defaults.
// No imports: tests load this file directly with node --test.

export const MERGE_FIELDS = [
  ['{first_name}', 'their first name'],
  ['{last_name}', 'their last name'],
  ['{business}', 'their business name'],
  ['{booking_link}', 'their interview booking page (only if they’ve been sent times)'],
]

export const TEMPLATE_LABELS = {
  next_steps: 'Interview times',
  follow_up: 'Follow-up',
  reminder: 'Reminder to book',
}

export const DEFAULT_TEMPLATES = {
  next_steps: {
    subject: 'Next steps for your Rad Pad application',
    body: `Hi {first_name},

Thanks again for applying to The Rad Pad. We loved reading about {business}, and we'd like to get to know you a little better.

The next step is a quick Zoom call. It's a relaxed conversation: we want to hear where your business is headed, and you get to ask us anything about the community.

Pick whichever time below works best. The Zoom link comes as soon as you book.`,
  },
  follow_up: {
    subject: 'Following up on your Rad Pad application',
    body: `Hi {first_name},

Quick follow-up on your application to The Rad Pad.

`,
  },
  reminder: {
    subject: 'Still want to grab a time?',
    body: `Hi {first_name},

Just bumping this up in case it got buried. We'd still love to talk about {business}.

Pick a time that works here: {booking_link}

None of them work? Reply to this email and we'll find another.`,
  },
}

export const templateFor = (key, saved) => {
  const s = saved && saved[key]
  return s && s.subject && s.body ? { subject: s.subject, body: s.body, saved: true } : { ...DEFAULT_TEMPLATES[key], saved: false }
}

export const usesBookingLink = text => /\{booking_link\}/i.test(String(text || ''))

// Unknown fields like {foo} are left as typed so a typo is visible in the preview.
// fields: { first_name, last_name, business, booking_link }
export function merge(text, fields = {}) {
  const v = {
    first_name: String(fields.first_name || '').trim() || 'there',
    last_name: String(fields.last_name || '').trim(),
    business: String(fields.business || '').trim() || 'your business',
    booking_link: String(fields.booking_link || '').trim(),
  }
  return String(text || '').replace(/\{(first_name|last_name|business|booking_link)\}/gi, (_, k) => v[k.toLowerCase()])
}

export const fieldsFor = (row, bookingUrl) => ({
  first_name: row && row.first_name,
  last_name: row && row.last_name,
  business: row && row.business_name,
  booking_link: bookingUrl || '',
})

// Most applicants one send can go to (each is its own Resend call).
export const MAX_APPLICANTS = 20

// "Times sent, not booked" for at least this many days.
export const NUDGE_DAYS = 3
export function needsNudge(invite, now = Date.now()) {
  if (!invite || invite.booked_at) return false
  const last = new Date(invite.last_email || invite.created_at).getTime()
  return now - last >= NUDGE_DAYS * 86400000
}

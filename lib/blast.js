// How a member email blast is spread over days.
// Blasts use at most BLAST_DAILY_CAP emails per UTC date (Resend's day), summed across
// all blasts, so the Resend free plan (100/day) keeps room for sign-in,
// bookings and reminders. Must equal the 55 in blast_claim_internal
// (docs/migrations/2026-12-09-member-blasts.sql). No imports: tests load this
// file directly with node --test.

export const BLAST_DAILY_CAP = 55

const etFormat = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' })

// 'YYYY-MM-DD' for the given moment in US Eastern time.
export const etDate = d => etFormat.format(d)

// Emails per day, today first. usedToday = blast emails already sent today.
export function splitPlan(total, usedToday = 0, cap = BLAST_DAILY_CAP) {
  const plan = []
  let left = Math.max(0, total)
  if (!left) return plan
  const first = Math.min(left, Math.max(0, cap - usedToday))
  plan.push(first)
  left -= first
  while (left > 0) {
    const n = Math.min(left, cap)
    plan.push(n)
    left -= n
  }
  return plan
}

// 'YYYY-MM-DD' for the given moment in UTC (the day Resend and the cap count).
export const utcDate = d => d.toISOString().slice(0, 10)

// Days from today (ET) until the cron sends the next batch. The cap and the
// cron's "already sent today" check follow the UTC date, and the cron runs at
// 7 AM ET (12:00 UTC). After the UTC date flips (7 or 8 PM ET), today's batch
// counts against tomorrow morning's UTC day, so the next batch waits a day more.
export const followUpOffset = (now = new Date()) => (etDate(now) === utcDate(now) ? 1 : 2)

// One ET date per day of the plan, starting at `today` ('YYYY-MM-DD').
export function planDates(plan, today, offset = 1) {
  const [y, m, d] = today.split('-').map(Number)
  return plan.map((_, i) => new Date(Date.UTC(y, m - 1, d + (i === 0 ? 0 : i + offset - 1))).toISOString().slice(0, 10))
}

export function planText(plan, offset = 1) {
  const next = offset === 1 ? 'tomorrow' : 'the day after tomorrow'
  if (!plan.length) return 'No one is on the login list.'
  if (plan.length === 1) return `Sends to all ${plan[0]} today.`
  if (plan[0] === 0) {
    const rest = plan.slice(1)
    return rest.length === 1
      ? `Today’s email limit is used up. Sends to ${rest[0]} ${next} at 7 AM ET.`
      : `Today’s email limit is used up. Sends at 7 AM ET over ${rest.length} days, starting ${next}.`
  }
  if (plan.length === 2) return `Sends to ${plan[0]} today and ${plan[1]} ${next} at 7 AM ET.`
  return `Sends to ${plan[0]} today, then the rest at 7 AM ET over ${plan.length - 1} days, starting ${next}.`
}

// True when a call on eventDate falls on day 2 or later of the plan, when call
// reminders and the blast share the same daily limit.
export function day2Clash(eventDate, plan, today, offset = 1) {
  if (!eventDate) return false
  return planDates(plan, today, offset).slice(1).includes(eventDate)
}

// FNV-1a, 32-bit, as 8 hex characters. Enough to tell batches apart; not security.
function fnv(text, seed) {
  let h = seed >>> 0
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0 }
  return h.toString(16).padStart(8, '0')
}

// Resend Idempotency-Key for one batch of one send: the same people in the same
// send give the same key, so a resent batch within 24h is not delivered twice.
export function batchKey(sendId, emails) {
  const list = [...emails].sort().join(',')
  return `blast-${sendId}-${list.split(',').length}-${fnv(list, 2166136261)}${fnv(list, 0x9747b28c)}`.slice(0, 256)
}

// A batch Resend refused as invalid (one bad address fails the whole batch).
// Those chunks are resent one email at a time so the good addresses still go.
export const isValidationFailure = out => !!out && !out.ok && (out.status === 422 || out.status === 400)

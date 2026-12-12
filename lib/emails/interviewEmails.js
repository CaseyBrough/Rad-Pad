// Emails for the applicant interview step. Each returns { subject, html, text }.
//   nextStepsEmail(...)          to the applicant: your message + the times to pick from
//   followUpEmail(...)           to the applicant: a freeform branded message
//   interviewBookedEmail(...)    to the applicant: you're booked (+ .ics attached by the caller)
//   interviewBookedAlertEmail(...) to the team: an applicant booked
// All applicant- and admin-supplied text is escaped.

import { shell, esc, p, label, panel, bullets, link } from './layout'
import { formatEastern, interviewUrl, SITE } from '../interview'

const HERO = 'https://www.theradpad.org/intake-cover.jpg'

const button = (href, text) =>
  `<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td bgcolor="#FF2D78" style="background-color:#FF2D78;border-radius:10px;"><a href="${esc(href)}" style="display:inline-block;padding:14px 26px;font-family:'DM Mono','Courier New',monospace;font-size:13px;letter-spacing:2px;text-transform:uppercase;color:#ffffff;text-decoration:none;">${esc(text)}</a></td></tr></table>`

// Web addresses in an admin-written message become links (after escaping).
const linkify = html => html.replace(/https?:\/\/[^\s<]+/g, m => {
  const url = m.replace(/[.,;:!?)]+$/, '')
  return `<a href="${url}" style="color:#00F5E4;text-decoration:underline;">${url}</a>${m.slice(url.length)}`
})
const paragraphs = text => String(text || '').trim().split(/\n\s*\n/).map(par => p(linkify(esc(par.trim())).replace(/\n/g, '<br>'))).join('')

const signoff = `<div style="font-family:'DM Sans',Arial,Helvetica,sans-serif;font-size:16px;color:#F8F5FF;">The Rad Pad</div>`

// ── Next steps: pick an interview time ──────────────────────────────────────
export function nextStepsEmail({ message, slots, duration, token, subject }) {
  const subj = String(subject || '').trim() || 'Next steps for your Rad Pad application'
  const times = slots.map(s => `<div style="padding:6px 0;">${link(interviewUrl(token, s), formatEastern(s))}</div>`).join('')
  const html = shell({
    title: subj,
    preheader: 'Pick a time for a quick Zoom call.',
    sub: 'New Member Intake',
    hero: HERO,
    eyebrow: 'Next steps',
    heading: 'Let’s get on a call',
    footer: 'You’re receiving this because you applied at theradpad.org/newmemberintake.',
    sections: [
      paragraphs(message),
      panel(label(`Pick a time · ${duration} min on Zoom`) + times +
        `<div style="padding-top:10px;font-size:13px;color:#9a94ad;">Times are US Eastern. The booking page shows them in your own time zone.</div>`, true),
      button(interviewUrl(token), 'Pick a time'),
      p('None of these work? Just reply to this email and we’ll find another time.') + signoff,
    ],
  })
  const text = `${String(message || '').trim()}

Pick a time (${duration} min on Zoom, times in US Eastern):
${slots.map(s => `- ${formatEastern(s)}: ${interviewUrl(token, s)}`).join('\n')}

Or see them in your time zone: ${interviewUrl(token)}

None of these work? Just reply to this email and we'll find another time.

The Rad Pad
theradpad.org
`
  return { subject: subj, html, text }
}

// ── Follow-up: anything you want to say, in the same branded shell ──────────
// bookingUrl: when set, a "Pick a time" button is added under the message.
export function followUpEmail({ subject, message, bookingUrl }) {
  const subj = String(subject || '').trim() || 'Following up on your Rad Pad application'
  const html = shell({
    title: subj,
    preheader: String(message || '').trim().split(/\n/).find(l => l.trim() && !/^hi\b/i.test(l.trim()))?.trim().slice(0, 120) || subj,
    sub: 'New Member Intake',
    hero: HERO,
    eyebrow: 'Your application',
    heading: subj,
    footer: 'You’re receiving this because you applied at theradpad.org/newmemberintake.',
    sections: [
      paragraphs(message),
      bookingUrl ? button(bookingUrl, 'Pick a time') : '',
      signoff,
    ].filter(Boolean),
  })
  const text = `${String(message || '').trim()}
${bookingUrl && !String(message || '').includes(bookingUrl) ? `\nPick a time: ${bookingUrl}\n` : ''}
The Rad Pad
theradpad.org
`
  return { subject: subj, html, text }
}

// ── Booked: to the applicant ────────────────────────────────────────────────
export function interviewBookedEmail(b) {
  const first = String(b.first_name || '').trim() || 'there'
  const when = formatEastern(b.booked_at)
  const html = shell({
    title: 'You’re booked',
    preheader: `Your Rad Pad call is set for ${when}.`,
    sub: 'New Member Intake',
    eyebrow: 'Call booked',
    heading: 'You’re booked',
    footer: 'You’re receiving this because you booked a call at theradpad.org.',
    sections: [
      p(`Hi ${esc(first)},`) + p('You’re all set. A calendar invite is attached.'),
      panel(label('When') + `<div style="color:#F8F5FF;">${esc(when)} · ${esc(b.duration_min)} min</div>` +
        (b.zoom_url ? `<div style="padding-top:14px;">${label('Where')}${link(b.zoom_url, 'Join the Zoom meeting')}${b.zoom_password ? `<div style="padding-top:6px;color:#D8D4E8;">Passcode: <span style="color:#F8F5FF;">${esc(b.zoom_password)}</span></div>` : ''}</div>` : `<div style="padding-top:14px;color:#D8D4E8;">We’ll email the Zoom link before the call.</div>`), true),
      b.zoom_url ? button(b.zoom_url, 'Join on Zoom') : '',
      p('Need to change the time? Just reply to this email.') + signoff,
    ].filter(Boolean),
  })
  const text = `Hi ${first},

You're all set. A calendar invite is attached.

When: ${when} (${b.duration_min} min)
${b.zoom_url ? `Zoom: ${b.zoom_url}${b.zoom_password ? `\nPasscode: ${b.zoom_password}` : ''}` : 'We will email the Zoom link before the call.'}

Need to change the time? Just reply to this email.

The Rad Pad
theradpad.org
`
  return { subject: `You’re booked: The Rad Pad call, ${when}`, html, text }
}

// ── Booked: to the team ─────────────────────────────────────────────────────
export function interviewBookedAlertEmail(b) {
  const name = `${b.first_name || ''} ${b.last_name || ''}`.trim()
  const when = formatEastern(b.booked_at)
  const html = shell({
    title: 'Interview booked',
    preheader: `${name} booked ${when}.`,
    sub: 'New Member Intake',
    eyebrow: 'Interview booked',
    heading: name,
    footer: 'Sent to the team when an applicant books an interview.',
    sections: [
      panel(bullets([
        `${esc(when)} · ${esc(b.duration_min)} min`,
        b.business_name ? esc(b.business_name) : null,
        link(`mailto:${b.email}`, b.email),
        b.zoom_url ? link(b.zoom_url, 'Zoom link') + (b.zoom_password ? ` · passcode ${esc(b.zoom_password)}` : '') : b.zoom_failed ? 'The Zoom meeting couldn’t be created. Make one and email them the link.' : 'No Zoom link was set on the invite. Email them one.',
      ].filter(Boolean)), true),
      p(`Read the application in ${link(`${SITE}/admin-rp2026`, 'Admin → New Applications')}. A calendar invite is attached.`),
    ],
  })
  const text = `${name} booked an interview.

When: ${when} (${b.duration_min} min)
${b.business_name ? `Business: ${b.business_name}\n` : ''}Email: ${b.email}
${b.zoom_url ? `Zoom: ${b.zoom_url}${b.zoom_password ? ` (passcode ${b.zoom_password})` : ''}` : b.zoom_failed ? "The Zoom meeting couldn't be created. Make one and email them the link." : 'No Zoom link was set on the invite. Email them one.'}

Admin: ${SITE}/admin-rp2026
`
  return { subject: `Interview booked: ${name}, ${when}`, html, text }
}

// Emails sent to members from the admin: the hub invite and announcements.
// Each returns { subject, html, text }. Member-supplied text is escaped.

import { shell, esc, p, panel, bullets, label } from './layout'

const SITE = 'https://www.theradpad.org'

const button = (href, text) =>
  `<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td bgcolor="#FF2D78" style="background-color:#FF2D78;border-radius:10px;"><a href="${esc(href)}" style="display:inline-block;padding:14px 26px;font-family:'DM Mono','Courier New',monospace;font-size:13px;letter-spacing:2px;text-transform:uppercase;color:#ffffff;text-decoration:none;">${esc(text)}</a></td></tr></table>`

// ── The hub invite ─────────────────────────────────────────────────────────
export function hubInviteEmail({ first, recordings }) {
  const hi = first ? `Hi ${esc(first)},` : 'Hi there,'
  const calls = recordings ? `${recordings} and counting` : 'and counting'
  const html = shell({
    title: 'Your Rad Pad hub is ready',
    preheader: 'Every call, the calendar and the people, in one place. You are on the list.',
    sub: 'Members Hub',
    eyebrow: 'You’re on the list',
    heading: 'The hub is ready for you',
    footer: 'You’re getting this because you’re a member of The Rad Pad.',
    sections: [
      p(hi) + p('The Rad Pad has a home base now, and your email is already on the members list.'),
      panel(label('What’s inside', '#00F5E4') + bullets([
        `Every call we’ve recorded (${esc(calls)}), searchable by topic and host`,
        'The calendar with the Zoom link for each call, and one tap to add it to yours',
        'The member directory and map, so you can find the editor in Denver or the shooter in Austin',
        'Perks, templates and the resources members share',
      ]), true),
      p('Signing in takes about 30 seconds. Enter this email address and we’ll send you a link. No password to remember.'),
      button(`${SITE}/login`, 'Open the hub'),
      p('<br>Once you’re in, add your profile and drop a pin on the map. That’s how members find you for referrals.') + p('See you on a call,<br>The Rad Pad'),
    ],
  })
  const text = `${first ? `Hi ${first},` : 'Hi there,'}

The Rad Pad has a home base now, and your email is already on the members list.

What's inside:
- Every call we've recorded (${calls}), searchable by topic and host
- The calendar with the Zoom link for each call, and one tap to add it to yours
- The member directory and map, so you can find the editor in Denver or the shooter in Austin
- Perks, templates and the resources members share

Signing in takes about 30 seconds. Enter this email address at ${SITE}/login and we'll send you a link. No password to remember.

Once you're in, add your profile and drop a pin on the map. That's how members find you for referrals.

See you on a call,
The Rad Pad`
  return { subject: 'Your Rad Pad hub is ready', html, text }
}

// ── An announcement from the bulletin board ────────────────────────────────
export function announcementEmail({ message }) {
  const clean = String(message || '').trim()
  const firstLine = clean.split('\n').map(s => s.replace(/^[^\p{L}\p{N}]+/u, '').trim()).find(Boolean) || 'News from The Rad Pad'
  const subject = firstLine.length > 70 ? `${firstLine.slice(0, 67).trimEnd()}...` : firstLine
  const body = esc(clean).replace(/\n{2,}/g, '</p><p style="margin:0 0 16px 0;">').replace(/\n/g, '<br>')
  const html = shell({
    title: subject,
    preheader: clean.slice(0, 120),
    sub: 'Bulletin board',
    eyebrow: 'From the bulletin board',
    heading: subject,
    footer: 'You’re getting this because you’re a member of The Rad Pad.',
    sections: [
      p(body),
      button(SITE, 'Open the hub'),
    ],
  })
  const text = `${clean}

Open the hub: ${SITE}

The Rad Pad`
  return { subject, html, text }
}

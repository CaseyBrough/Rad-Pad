// Branded occasion emails (end-of-year call, anniversary, milestone, holiday).
// Plain announcements use announcementEmail in memberEmails.js instead.
// Imports carry extensions so node --test can load this file.
// Returns { subject, html, text }. Admin-typed text is escaped.

import { shell, esc, p } from './layout.js'
import { occasionByKey } from '../occasions.js'

const SITE = 'https://www.theradpad.org'

export const FOOTER_LINE = "Reply to this email if you'd rather not get these."

const BUTTONS = {
  rsvp: { href: `${SITE}/calendar`, text: 'I’m in' },
  hub: { href: SITE, text: 'Open the hub' },
}

const button = (href, text) =>
  `<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td bgcolor="#FF2D78" style="background-color:#FF2D78;border-radius:10px;"><a href="${esc(href)}" style="display:inline-block;padding:14px 26px;font-family:'DM Mono','Courier New',monospace;font-size:13px;letter-spacing:2px;text-transform:uppercase;color:#ffffff;text-decoration:none;">${esc(text)}</a></td></tr></table>`

// The message in a panel whose border and label take the occasion's accent.
const accentPanel = (labelText, inner, accent) =>
  `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#1A1622" style="background-color:#1A1622;border:1px solid ${accent};border-radius:12px;"><tr><td style="padding:20px 22px;">` +
  `<div style="font-family:'DM Mono','Courier New',monospace;font-size:11px;letter-spacing:2px;text-transform:uppercase;color:${accent};padding-bottom:10px;">${esc(labelText)}</div>` +
  `${inner}</td></tr></table>`

const paragraphs = text =>
  esc(String(text || '').trim()).split(/\n{2,}/).map(chunk => `<p style="margin:0 0 14px 0;">${chunk.replace(/\n/g, '<br>')}</p>`).join('')

export function occasionEmail({ occasion, subject, message, button: buttonKey, first }) {
  const o = occasionByKey(occasion) || occasionByKey('milestone')
  const btn = BUTTONS[buttonKey] || BUTTONS.hub
  const hi = first ? `Hi ${esc(first)},` : 'Hi there,'
  const clean = String(message || '').trim()
  const html = shell({
    title: subject,
    preheader: clean.slice(0, 120),
    sub: o.label,
    heading: subject,
    footer: `${esc(FOOTER_LINE)}<br>You’re getting this because you’re a member of The Rad Pad.`,
    sections: [
      p(hi),
      accentPanel(o.eyebrow, paragraphs(clean), o.accent),
      '<br>' + button(btn.href, btn.text),
      p('<br>See you soon,<br>The Rad Pad'),
    ],
  })
  const text = `${first ? `Hi ${first},` : 'Hi there,'}

${clean}

${btn.text}: ${btn.href}

See you soon,
The Rad Pad

${FOOTER_LINE}`
  return { subject, html, text }
}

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

// ── Morning-of reminder (to members who said they're coming) ───────────────
export function callReminderEmail({ first, event, topics = [], going = 0 }) {
  const when = [event.time, event.duration].filter(Boolean).join(' · ')
  const sections = [
    p(first ? `Hi ${esc(first)},` : 'Hi there,') + p(`Quick reminder: you said you’re coming to today’s call${going > 1 ? `, along with ${going - 1} other member${going - 1 === 1 ? '' : 's'}` : ''}.`),
    panel(label('Today', '#00F5E4') + `<div style="color:#F8F5FF;font-size:18px;font-weight:500;padding-bottom:4px;">${esc(event.title)}</div><div style="color:#D8D4E8;">${esc(when)}</div>`, true),
  ]
  if (topics.length) sections.push(panel(label('Members want to cover') + bullets(topics.map(t => esc(t)))))
  if (event.zoom_url) sections.push(button(event.zoom_url, 'Join on Zoom'))
  sections.push(p('<br>See you there,<br>The Rad Pad'))
  const html = shell({
    title: `Today: ${event.title}`, preheader: `${event.title} is today${event.time ? ` at ${event.time}` : ''}.`,
    sub: 'Call reminder', eyebrow: 'Today’s call', heading: event.title,
    footer: 'You’re getting this because you said you’re coming to this call in the hub.', sections,
  })
  const text = `${first ? `Hi ${first},` : 'Hi there,'}

Quick reminder: you said you're coming to today's call.

${event.title}
${when}
${topics.length ? `\nMembers want to cover:\n${topics.map(t => `- ${t}`).join('\n')}\n` : ''}${event.zoom_url ? `\nJoin on Zoom: ${event.zoom_url}\n` : ''}
See you there,
The Rad Pad`
  return { subject: `Today: ${event.title}${event.time ? ` at ${event.time}` : ''}`, html, text }
}

// ── Member digest (every 2 weeks by default) ───────────────────────────────────────────────────────────────────────────────────────
const prettyDay = ymd => {
  const [y, m, d] = String(ymd).split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' })
}
const clip = (s, n) => { const t = String(s || '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t }

export function weeklyDigestEmail({ intro, calls, topics, recordings, catchUp = false, newMembers, newPins, perks }) {
  const sections = []
  if (intro && intro.trim()) sections.push(p(esc(intro.trim()).replace(/\n{2,}/g, '</p><p style="margin:0 0 16px 0;">').replace(/\n/g, '<br>')))
  if (calls.length) {
    const rows = calls.map((c, i) => `<div style="padding:${i ? '14px' : '0'} 0 0 0;${i ? 'border-top:1px solid #2a2433;margin-top:14px;' : ''}"><div style="color:#00F5E4;font-family:'DM Mono','Courier New',monospace;font-size:12px;letter-spacing:1px;">${esc(prettyDay(c.event_date))}${c.time ? ` · ${esc(c.time)}` : ''}</div><div style="color:#F8F5FF;font-size:17px;font-weight:500;padding-top:4px;">${esc(c.title)}</div>${c.description ? `<div style="color:#D8D4E8;font-size:14px;padding-top:4px;">${esc(clip(c.description, 180))}</div>` : ''}</div>`).join('')
    sections.push(panel(label('Coming up', '#00F5E4') + rows, true))
    if (topics.length) sections.push(panel(label('Members want to cover next') + bullets(topics.map(t => esc(t)))))
    sections.push(button(`${SITE}/calendar`, 'Say you’re in'))
  }
  if (recordings.length) {
    sections.push(`<br>${label(catchUp ? 'Catch up on the latest call' : 'New recordings', '#00F5E4')}` + recordings.map(r => `<div style="padding-bottom:14px;"><a href="${esc(`${SITE}/recordings?v=${r.id}`)}" style="color:#F8F5FF;font-size:16px;font-weight:500;text-decoration:none;">${esc(r.title)} →</a><div style="color:#D8D4E8;font-size:14px;padding-top:3px;">${esc(clip(r.notes?.summary || r.description, 200))}</div></div>`).join(''))
  }
  const community = []
  if (newMembers.length) community.push(`New in the Directory: ${esc(newMembers.slice(0, 6).join(', '))}${newMembers.length > 6 ? ` and ${newMembers.length - 6} more` : ''}.`)
  if (newPins) community.push(`${newPins} new pin${newPins === 1 ? '' : 's'} on the map.`)
  perks.forEach(l => community.push(`New perk: <b style="color:#F8F5FF;">${esc(l.name)}</b>${l.perk_note ? `, ${esc(l.perk_note)}` : ''}${l.perk_code ? ` (code ${esc(l.perk_code)})` : ''}.`))
  if (community.length) sections.push(panel(label('Around the community') + bullets(community)))
  sections.push(p('<br>Not in the Directory yet? Add your profile and a map pin from the hub home page. It’s how members find you for referrals.') + p('See you on a call,<br>The Rad Pad'))

  const subject = calls[0] ? `Coming up at The Rad Pad: ${clip(calls[0].title, 60)}` : 'What’s new at The Rad Pad'
  const html = shell({
    title: subject, preheader: calls[0] ? `${calls[0].title} on ${prettyDay(calls[0].event_date)}. Plus new recordings and members.` : 'New recordings, members and perks.',
    sub: 'Member update', eyebrow: 'Since last time', heading: 'What’s happening at the Pad',
    footer: 'You’re getting this email every couple of weeks because you’re a member of The Rad Pad.', sections,
  })
  const text = [
    intro && intro.trim(),
    calls.length && `COMING UP\n${calls.map(c => `- ${prettyDay(c.event_date)}${c.time ? ` · ${c.time}` : ''}: ${c.title}`).join('\n')}\nSay you're in: ${SITE}/calendar`,
    topics.length && `MEMBERS WANT TO COVER NEXT\n${topics.map(t => `- ${t}`).join('\n')}`,
    recordings.length && `${catchUp ? 'CATCH UP ON THE LATEST CALL' : 'NEW RECORDINGS'}\n${recordings.map(r => `- ${r.title}: ${SITE}/recordings?v=${r.id}`).join('\n')}`,
    community.length && `AROUND THE COMMUNITY\n${community.map(c => `- ${c.replace(/<[^>]+>/g, '')}`).join('\n')}`,
    'See you on a call,\nThe Rad Pad',
  ].filter(Boolean).join('\n\n')
  return { subject, html, text }
}

// ── Gig board: someone is interested in your post ──────────────────────────
const KIND_LABEL = { need: 'your post', offer: 'your availability post', referral: 'your referral' }
export function gigInterestEmail({ toFirst, fromName, fromEmail, title, kind, note }) {
  const sections = [
    p(toFirst ? `Hi ${esc(toFirst)},` : 'Hi there,') + p(`<b style="color:#F8F5FF;">${esc(fromName)}</b> is interested in ${KIND_LABEL[kind] || 'your post'} on the Rad Pad gig board.`),
    panel(label('Your post', '#00F5E4') + `<div style="color:#F8F5FF;font-size:16px;">${esc(title)}</div>`, true),
  ]
  if (note && note.trim()) sections.push(panel(label(`Note from ${fromName}`) + `<div style="color:#D8D4E8;white-space:pre-wrap;">${esc(note.trim())}</div>`))
  sections.push(p(`Just hit reply to talk to ${esc(fromName)} directly (${esc(fromEmail)}).`))
  sections.push(p('When it’s sorted, mark the post as filled on the gig board so others know.<br><br>The Rad Pad'))
  const html = shell({ title: `${fromName} is interested: ${title}`, preheader: `${fromName} replied to your gig board post.`, sub: 'Gig board', eyebrow: 'Someone’s interested', heading: title, footer: 'You’re getting this because you posted on the Rad Pad gig board.', sections })
  const text = `${toFirst ? `Hi ${toFirst},` : 'Hi there,'}

${fromName} is interested in ${KIND_LABEL[kind] || 'your post'} on the Rad Pad gig board: "${title}".
${note && note.trim() ? `\nTheir note:\n${note.trim()}\n` : ''}
Reply to this email to talk to ${fromName} directly (${fromEmail}).

The Rad Pad`
  return { subject: `${fromName} is interested: ${title}`, html, text }
}

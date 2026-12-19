// The Paddies: the 1st Annual Rad Pad Awards (Year One call, Dec 18 2026).
// Same names and lines as the Year One deck. `winner` is who won on the call.
// "Have You Tried Asking Claude?" went to a topic and is not sent (Casey, Dec 18).
// No imports: tests load this file directly with node --test.

export const SITE = 'https://www.theradpad.org'
export const TROPHY_URL = `${SITE}/paddy-trophy.jpg`
export const BOX_GIF_URL = `${SITE}/paddy-box.gif`
export const CEREMONY_DATE = 'December 18, 2026'

export const PADDIES = [
  { id: 'casey-was-busy', no: '01', kind: 'data', name: 'The “Casey Was Busy” Award', reason: 'Most calls hosted by someone who is not Casey. Carried the room while the boss was out.', winner: 'Josh Ferguson', detail: '7 calls hosted in 2026' },
  { id: 'wrap-up', no: '02', kind: 'data', name: 'The “Should We Wrap Up?” Award', reason: 'Longest call of the year. Nobody wrapped up.', winner: "Casey O'Farrell", detail: 'Build Your Website with Claude Code · 3 hours flat · Nov 3' },
  { id: 'emotional-damage', no: '03', kind: 'data', name: 'The “Emotional Damage” Award', reason: 'For the call where feelings got hurt and businesses got better.', winner: 'Jordan Turner', detail: 'The ROAST · 2 hrs 45 min · Oct 13' },
  { id: 'live-here', no: '04', kind: 'data', name: 'The “Do You Two Just Live Here?” Award', reason: 'Most calls hosted, runner-up division. A tie, because neither would leave.', winner: 'Geet Chahil and Rebecca Hormozi, one each', detail: '4 calls hosted in 2026' },
  { id: 'wait-thats-it', no: '06', kind: 'data', name: 'The “Wait, That’s It?” Award', reason: 'Shortest call of the year. In, out, gone.', winner: 'Mattin Peikari', detail: 'Mock Discovery Call · 31 minutes · May 19' },
  { id: 'believe-in-you', no: '07', kind: 'vote', name: 'The “We Believe in You” Award', reason: 'Most likely to finally raise their rates in January. For real this time.', winner: 'Matt Davidge', detail: 'Voted by the room' },
  { id: 'screenshot-it', no: '08', kind: 'vote', name: 'The “Screenshot It, Post It in Slack” Award', reason: 'Best win of 2026. The booking that made the whole chat lose it.', winner: 'Kasey Bruce', detail: 'Voted by the room' },
  { id: 'open-source-human', no: '09', kind: 'vote', name: 'The “Open Source Human” Award', reason: 'Most generous with the playbook. Templates, pricing, contacts. Zero gatekeeping.', winner: "Casey O'Farrell", detail: 'Voted by the room' },
  { id: 'had-to-say-it', no: '10', kind: 'vote', name: 'The “Somebody Had to Say It” Award', reason: 'Hottest take on a call. Said out loud what the rest of us were thinking.', winner: 'Geet Chahil', detail: 'Voted by the room' },
  { id: 'built-an-app', no: '11', kind: 'vote', name: 'The “I Built an App for That” Award', reason: 'Most likely to build an app instead of doing the actual work. You know who you are.', winner: 'Dylan Smith', detail: 'Voted by the room' },
]

export const paddyById = id => PADDIES.find(p => p.id === id) || null

// "The “Casey Was Busy” Award" -> "Casey Was Busy" (for file names and short labels)
export const shortName = award => String(award.name).replace(/^The\s+/, '').replace(/\s+Award$/, '').replace(/[“”"]/g, '')

// How many Paddies, in words, for the email copy.
export const countWord = n => ['', 'One (1) Paddy', 'Two (2) Paddies', 'Three (3) Paddies'][n] || `${n} Paddies`

export const certificateFilename = (name, award) =>
  `Paddy-${shortName(award)}-${name}`.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 90) + '.jpg'

// Who gets which email after the Dec 18 call: one email per person, with every
// award they won in it. Names match the login list so the admin can fill emails.
export const WINNER_SENDS = [
  { name: 'Josh Ferguson', awards: ['casey-was-busy'] },
  { name: 'Jordan Turner', awards: ['emotional-damage'] },
  { name: 'Geet Chahil', awards: ['live-here', 'had-to-say-it'] },
  { name: 'Rebecca Hormozi', awards: ['live-here'] },
  { name: 'Mattin Peikari', awards: ['wait-thats-it'] },
  { name: 'Matt Davidge', awards: ['believe-in-you'] },
  { name: 'Kasey Bruce', awards: ['screenshot-it'] },
  { name: 'Dylan Smith', awards: ['built-an-app'] },
  { name: "Casey O'Farrell", awards: ['wrap-up', 'open-source-human'] },
]

// The unboxing page for a winner: /paddies/<slug>. Only people in WINNER_SENDS
// have one, and the email links to it only when the awards match that entry.
export const winnerSlug = name => String(name || '').toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
export const sendBySlug = slug => WINNER_SENDS.find(w => winnerSlug(w.name) === slug) || null
export function unboxUrl(name, awardIds) {
  const w = WINNER_SENDS.find(x => x.name.toLowerCase() === String(name || '').trim().toLowerCase())
  if (!w) return null
  const want = [...(awardIds || [])].sort().join(',')
  if (want !== [...w.awards].sort().join(',')) return null
  return `${SITE}/paddies/${winnerSlug(w.name)}`
}

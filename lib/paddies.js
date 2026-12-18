// The Paddies: the 1st Annual Rad Pad Awards (Year One call, Dec 18 2026).
// Same names and lines as the Year One deck. `winner` and `detail` are what the
// deck already decided; the five live-vote awards have no winner until the call.
// No imports: tests load this file directly with node --test.

export const SITE = 'https://www.theradpad.org'
export const TROPHY_URL = `${SITE}/paddy-trophy.jpg`
export const CEREMONY_DATE = 'December 18, 2026'

export const PADDIES = [
  { id: 'casey-was-busy', no: '01', kind: 'data', name: 'The “Casey Was Busy” Award', reason: 'Most calls hosted by someone who is not Casey. Carried the room while the boss was out.', winner: 'Josh Ferguson', detail: '7 calls hosted in 2026' },
  { id: 'wrap-up', no: '02', kind: 'data', name: 'The “Should We Wrap Up?” Award', reason: 'Longest call of the year. Nobody wrapped up.', winner: 'Casey', detail: 'Build Your Website with Claude Code · 3 hours flat · Nov 3' },
  { id: 'emotional-damage', no: '03', kind: 'data', name: 'The “Emotional Damage” Award', reason: 'For the call where feelings got hurt and businesses got better.', winner: 'Jordan T.', detail: 'The ROAST · 2 hrs 45 min · Oct 13' },
  { id: 'live-here', no: '04', kind: 'data', name: 'The “Do You Two Just Live Here?” Award', reason: 'Most calls hosted, runner-up division. A tie, because neither would leave.', winner: 'Geet and Rebecca, one each', detail: '4 calls hosted in 2026' },
  { id: 'ask-claude', no: '05', kind: 'data', name: 'The “Have You Tried Asking Claude?” Award', reason: 'The topic we could not shut up about.', winner: 'AI & Claude (a topic, not a person)', detail: 'In 12 of 53 call titles' },
  { id: 'wait-thats-it', no: '06', kind: 'data', name: 'The “Wait, That’s It?” Award', reason: 'Shortest call of the year. In, out, gone.', winner: 'Mattin', detail: 'Mock Discovery Call · 31 minutes · May 19' },
  { id: 'believe-in-you', no: '07', kind: 'vote', name: 'The “We Believe in You” Award', reason: 'Most likely to finally raise their rates in January. For real this time.', winner: '', detail: 'Voted by the room' },
  { id: 'screenshot-it', no: '08', kind: 'vote', name: 'The “Screenshot It, Post It in Slack” Award', reason: 'Best win of 2026. The booking that made the whole chat lose it.', winner: '', detail: 'Voted by the room' },
  { id: 'open-source-human', no: '09', kind: 'vote', name: 'The “Open Source Human” Award', reason: 'Most generous with the playbook. Templates, pricing, contacts. Zero gatekeeping.', winner: '', detail: 'Voted by the room' },
  { id: 'had-to-say-it', no: '10', kind: 'vote', name: 'The “Somebody Had to Say It” Award', reason: 'Hottest take on a call. Said out loud what the rest of us were thinking.', winner: '', detail: 'Voted by the room' },
  { id: 'built-an-app', no: '11', kind: 'vote', name: 'The “I Built an App for That” Award', reason: 'Most likely to build an app instead of doing the actual work. You know who you are.', winner: '', detail: 'Voted by the room' },
]

export const paddyById = id => PADDIES.find(p => p.id === id) || null

// "The “Casey Was Busy” Award" -> "Casey Was Busy" (for file names and short labels)
export const shortName = award => String(award.name).replace(/^The\s+/, '').replace(/\s+Award$/, '').replace(/[“”"]/g, '')

export const certificateFilename = (name, award) =>
  `Paddy-${shortName(award)}-${name}`.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 90) + '.jpg'

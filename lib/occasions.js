// Occasion emails for the Announcements tab: the list, the holidays, and the
// draft copy each one starts with. Casey edits the draft before sending.
// No imports: tests load this file directly with node --test.

export const OCCASIONS = [
  { key: 'plain', label: 'Plain announcement', button: 'hub', accent: '#FF2D78', eyebrow: 'From the bulletin board' },
  { key: 'end_of_year', label: 'End-of-year call', button: 'rsvp', accent: '#00F5E4', eyebrow: 'Last call of the year' },
  { key: 'anniversary', label: '1-year anniversary', button: 'hub', accent: '#FF2D78', eyebrow: 'One year of The Rad Pad' },
  { key: 'milestone', label: 'Milestone', button: 'hub', accent: '#FFC94D', eyebrow: 'Milestone' },
  { key: 'holiday', label: 'Holiday', button: 'hub', accent: '#00F5E4', eyebrow: 'From all of us' },
]

export const HOLIDAYS = [
  { key: 'new_year', label: 'New Year’s Day' },
  { key: 'canada_day', label: 'Canada Day' },
  { key: 'july_4', label: 'Independence Day' },
  { key: 'labor_day', label: 'Labor / Labour Day' },
  { key: 'ca_thanksgiving', label: 'Canadian Thanksgiving' },
  { key: 'us_thanksgiving', label: 'US Thanksgiving' },
  { key: 'holidays', label: 'Happy Holidays' },
]

export const occasionByKey = key => OCCASIONS.find(o => o.key === key)
export const holidayByKey = key => HOLIDAYS.find(h => h.key === key)

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

// 'Thursday, Dec 18' from '2026-12-18'; '' when the date can't be read.
export function prettyEventDate(eventDate) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(eventDate || ''))
  if (!m) return ''
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]))
  return `${DAYS[d.getUTCDay()]}, ${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`
}

const whenLine = event => {
  if (!event) return 'the date is on the calendar'
  const day = prettyEventDate(event.event_date)
  return [day, event.time].filter(Boolean).join(' at ') || 'the date is on the calendar'
}

const HOLIDAY_COPY = {
  new_year: ['Happy New Year from The Rad Pad', 'New year, same crew, bigger goals.\n\nThanks for showing up, sharing what works and sending work each other’s way. Here’s to the best year your business has had yet.'],
  canada_day: ['Happy Canada Day from The Rad Pad', 'Happy Canada Day to our Canadian members.\n\nStep away from the timeline today. The renders will still be there tomorrow.'],
  july_4: ['Happy Fourth from The Rad Pad', 'Happy Independence Day.\n\nHope you’re shooting fireworks for fun today, not for a client. Enjoy the day off.'],
  labor_day: ['Happy Labor Day (and Labour Day)', 'One email, both spellings.\n\nYou put in the work all year. Take today off, and we’ll see you back in the hub this week.'],
  ca_thanksgiving: ['Happy Thanksgiving, Canada', 'Happy Thanksgiving to our Canadian members.\n\nWe’re thankful you’re part of this. Eat well and keep the laptop closed.'],
  us_thanksgiving: ['Happy Thanksgiving from The Rad Pad', 'Happy Thanksgiving.\n\nThis group exists because people keep showing up for each other. Thank you for being one of them.'],
  holidays: ['Happy Holidays from The Rad Pad', 'However you celebrate, we hope you get some real time off.\n\nThanks for making this the best room in the business this year. See you in the new year.'],
}

// Draft subject, message and button for an occasion. Throws for unknown keys.
export function draftFor(occasion, { holiday, event } = {}) {
  const o = occasionByKey(occasion)
  if (!o) throw new Error('unknown-occasion')
  switch (occasion) {
    case 'plain':
      return { subject: '', message: '', button: 'hub' }
    case 'end_of_year': {
      const title = event?.title || 'our end-of-year call'
      return {
        subject: 'Last call of the year: you in?',
        message: `We’re closing out the year together on ${title}, ${whenLine(event)}.\n\nBring your wins, your misses and one thing you’re changing next year. No slides, no pitch. Just the crew.\n\nHit the button so we know you’re coming.`,
        button: 'rsvp',
      }
    }
    case 'anniversary':
      return {
        subject: 'The Rad Pad is one year old',
        message: 'One year ago this was an idea. Now it’s a room full of people who build video businesses and actually help each other.\n\nThank you for every call you jumped on, every question you asked and every referral you sent.\n\nYear two starts now. Come say hi in the hub.',
        button: 'hub',
      }
    case 'milestone':
      return {
        subject: 'We just hit a milestone',
        message: 'Quick one: we just hit [the milestone].\n\nThat happened because of you. Thanks for showing up and making this group what it is.',
        button: 'hub',
      }
    case 'holiday': {
      const h = holidayByKey(holiday) || holidayByKey('holidays')
      const [subject, message] = HOLIDAY_COPY[h.key]
      return { subject, message, button: 'hub' }
    }
  }
}

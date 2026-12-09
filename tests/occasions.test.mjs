import { test } from 'node:test'
import assert from 'node:assert/strict'
import { OCCASIONS, HOLIDAYS, draftFor } from '../lib/occasions.js'
import { occasionEmail, FOOTER_LINE } from '../lib/emails/occasionEmails.js'

const esc = s => s.replace(/'/g, '&#39;')
const EVENT = { title: 'Year-end call', event_date: '2026-12-18', time: '3:00pm EST' }

test('occasion and holiday lists have the agreed keys', () => {
  assert.deepEqual(OCCASIONS.map(o => o.key), ['plain', 'end_of_year', 'anniversary', 'milestone', 'holiday'])
  assert.deepEqual(HOLIDAYS.map(h => h.key), ['new_year', 'canada_day', 'july_4', 'labor_day', 'ca_thanksgiving', 'us_thanksgiving', 'holidays'])
  assert.equal(OCCASIONS.find(o => o.key === 'end_of_year').button, 'rsvp')
})

test('every non-plain occasion has a usable draft', () => {
  for (const o of OCCASIONS.filter(o => o.key !== 'plain')) {
    const d = draftFor(o.key, { holiday: 'new_year', event: EVENT })
    assert.ok(d.subject.length >= 1 && d.subject.length <= 200, o.key)
    assert.ok(d.message.trim().length > 0, o.key)
    assert.equal(d.button, o.button, o.key)
  }
})

test('end-of-year draft says "our end-of-year call" with the date, not the raw event title', () => {
  const d = draftFor('end_of_year', { event: { ...EVENT, title: 'End-of-year call!!!' } })
  assert.match(d.message, /on our end-of-year call on Friday, Dec 18 at 3:00pm EST\./)
  assert.doesNotMatch(d.message, /!!!/)
  assert.match(draftFor('end_of_year').message, /on our end-of-year call\. The date is on the calendar\./)
})

test('holiday draft names the holiday', () => {
  assert.match(draftFor('holiday', { holiday: 'canada_day' }).subject, /Canada Day/)
})

test('unknown occasion throws', () => {
  assert.throws(() => draftFor('nope'), /unknown-occasion/)
})

test('occasion email escapes text, greets by name, carries the footer line and hub button', () => {
  const m = occasionEmail({ occasion: 'milestone', subject: 'S', message: '<b>hi</b>', button: 'hub', first: 'Ana' })
  assert.equal(m.subject, 'S')
  assert.ok(m.html.includes('&lt;b&gt;hi&lt;/b&gt;'))
  assert.ok(!m.html.includes('<b>hi</b>'))
  assert.ok(m.html.includes('Hi Ana,'))
  assert.ok(m.html.includes(esc(FOOTER_LINE)))
  assert.ok(m.html.includes('href="https://www.theradpad.org"'))
  assert.ok(m.text.includes('Open the hub: https://www.theradpad.org'))
  assert.ok(m.text.includes(FOOTER_LINE))
})

test('rsvp button points at the calendar; no name means Hi there', () => {
  const m = occasionEmail({ occasion: 'end_of_year', subject: 'S', message: 'M', button: 'rsvp', event: EVENT })
  assert.ok(m.html.includes('https://www.theradpad.org/calendar'))
  assert.ok(m.html.includes('Hi there,'))
})

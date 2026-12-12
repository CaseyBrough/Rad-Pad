import { test } from 'node:test'
import assert from 'node:assert/strict'
import { merge, fieldsFor, templateFor, usesBookingLink, needsNudge, DEFAULT_TEMPLATES, NUDGE_DAYS } from '../lib/applicantTemplates.js'

const row = { first_name: 'Dana', last_name: 'Reyes', business_name: 'Reyes Films' }

test('merge fills in applicant fields', () => {
  assert.equal(merge('Hi {first_name} {last_name} of {business}', fieldsFor(row)), 'Hi Dana Reyes of Reyes Films')
})

test('merge is case-insensitive and falls back when a field is empty', () => {
  assert.equal(merge('Hi {FIRST_NAME}, about {business}', fieldsFor({})), 'Hi there, about your business')
})

test('merge leaves unknown fields as typed so typos show in the preview', () => {
  assert.equal(merge('Hi {firstname}', fieldsFor(row)), 'Hi {firstname}')
})

test('booking link merges and is detected', () => {
  assert.ok(usesBookingLink(DEFAULT_TEMPLATES.reminder.body))
  assert.ok(!usesBookingLink(DEFAULT_TEMPLATES.follow_up.body))
  assert.equal(merge('Book: {booking_link}', fieldsFor(row, 'https://x.test/i?t=1')), 'Book: https://x.test/i?t=1')
})

test('saved templates win over the built-in ones', () => {
  assert.equal(templateFor('follow_up', {}).saved, false)
  const t = templateFor('follow_up', { follow_up: { subject: 'S', body: 'B' } })
  assert.deepEqual(t, { subject: 'S', body: 'B', saved: true })
})

test('nudge after 3 days without a booking, counted from the last email', () => {
  const now = Date.parse('2026-12-12T00:00:00Z')
  const days = n => new Date(now - n * 86400000).toISOString()
  assert.equal(NUDGE_DAYS, 3)
  assert.equal(needsNudge(null, now), false)
  assert.equal(needsNudge({ created_at: days(4) }, now), true)
  assert.equal(needsNudge({ created_at: days(2) }, now), false)
  assert.equal(needsNudge({ created_at: days(4), booked_at: days(1) }, now), false)
  assert.equal(needsNudge({ created_at: days(6), last_email: days(1) }, now), false)
})

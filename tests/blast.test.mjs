import { test } from 'node:test'
import assert from 'node:assert/strict'
import { BLAST_DAILY_CAP, splitPlan, planText, planDates, day2Clash, etDate, followUpOffset } from '../lib/blast.js'

test('daily cap is 55', () => assert.equal(BLAST_DAILY_CAP, 55))

test('splitPlan spreads a list over days at 55 a day', () => {
  assert.deepEqual(splitPlan(107), [55, 52])
  assert.deepEqual(splitPlan(110), [55, 55])
  assert.deepEqual(splitPlan(30), [30])
  assert.deepEqual(splitPlan(0), [])
})

test('splitPlan counts what other blasts already used today', () => {
  assert.deepEqual(splitPlan(107, 40), [15, 55, 37])
  assert.deepEqual(splitPlan(10, 55), [0, 10])
})

test('planText words the plan', () => {
  assert.equal(planText([55, 52]), 'Sends to 55 today and 52 tomorrow at 7 AM ET.')
  assert.equal(planText([30]), 'Sends to all 30 today.')
  assert.equal(planText([15, 55, 37]), 'Sends to 15 today, then the rest at 7 AM ET over 2 days, starting tomorrow.')
  assert.equal(planText([0, 10]), 'Today’s email limit is used up. Sends to 10 tomorrow at 7 AM ET.')
  assert.equal(planText([]), 'No one is on the login list.')
})

test('planDates gives one ET date per day, across a year end', () => {
  assert.deepEqual(planDates([55, 52], '2026-12-31'), ['2026-12-31', '2027-01-01'])
})

test('day2Clash flags a call on day 2 or later only', () => {
  assert.equal(day2Clash('2026-12-18', [55, 52], '2026-12-17'), true)
  assert.equal(day2Clash('2026-12-17', [55, 52], '2026-12-17'), false)
  assert.equal(day2Clash('2026-12-18', [30], '2026-12-17'), false)
})

test('etDate uses US Eastern time', () => {
  assert.equal(etDate(new Date('2026-12-10T03:30:00Z')), '2026-12-09')
})

import { batchKey, isValidationFailure } from '../lib/blast.js'

test('batchKey is the same for the same people in any order, and differs by send', () => {
  const a = batchKey('send-1', ['b@x.com', 'a@x.com'])
  assert.equal(a, batchKey('send-1', ['a@x.com', 'b@x.com']))
  assert.notEqual(a, batchKey('send-2', ['a@x.com', 'b@x.com']))
  assert.notEqual(a, batchKey('send-1', ['a@x.com', 'c@x.com']))
  assert.ok(a.length <= 256)
})

test('isValidationFailure spots a Resend 422 so the chunk is retried one by one', () => {
  assert.equal(isValidationFailure({ ok: false, status: 422 }), true)
  assert.equal(isValidationFailure({ ok: false, status: 400 }), true)
  assert.equal(isValidationFailure({ ok: false, status: 429 }), false)
  assert.equal(isValidationFailure({ ok: false, status: 500 }), false)
  assert.equal(isValidationFailure({ ok: true }), false)
})

test('followUpOffset: after the UTC date flips in the ET evening, the next batch waits a day more', () => {
  assert.equal(followUpOffset(new Date('2026-12-09T17:53:00Z')), 1) // 12:53 PM ET
  assert.equal(followUpOffset(new Date('2026-12-10T01:30:00Z')), 2) // 8:30 PM ET
})

test('planText and planDates follow the offset', () => {
  assert.equal(planText([55, 52], 2), 'Sends to 55 today and 52 the day after tomorrow at 7 AM ET.')
  assert.deepEqual(planDates([55, 52], '2026-12-09', 2), ['2026-12-09', '2026-12-11'])
  assert.equal(day2Clash('2026-12-10', [55, 52], '2026-12-09', 2), false)
  assert.equal(day2Clash('2026-12-11', [55, 52], '2026-12-09', 2), true)
})

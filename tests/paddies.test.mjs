import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PADDIES, paddyById, certificateFilename } from '../lib/paddies.js'
import { paddyEmail } from '../lib/emails/paddyEmail.js'

test('eleven Paddies: six from the data, five voted live', () => {
  assert.equal(PADDIES.length, 11)
  assert.equal(PADDIES.filter(p => p.kind === 'data').length, 6)
  assert.equal(PADDIES.filter(p => p.kind === 'vote').length, 5)
  assert.equal(new Set(PADDIES.map(p => p.id)).size, 11)
})

test('email names the winner and award, and escapes what the admin types', () => {
  const m = paddyEmail({ awardId: 'believe-in-you', name: 'Ana <b>Ruiz</b>', note: 'Raise them.\n<script>' })
  assert.match(m.subject, /^Ana, a package from The Paddies/)
  assert.ok(m.html.includes('Ana &lt;b&gt;Ruiz&lt;/b&gt;'))
  assert.ok(!m.html.includes('<script>'))
  assert.ok(m.html.includes('We Believe in You'))
  assert.ok(m.html.includes('Raise them.<br>&lt;script&gt;'))
  assert.ok(m.html.includes('https://www.theradpad.org/paddy-trophy.jpg'))
  assert.ok(m.text.includes('A word from the committee:'))
})

test('detail defaults to the award line and can be blanked', () => {
  assert.ok(paddyEmail({ awardId: 'casey-was-busy', name: 'Josh Ferguson' }).html.includes('7 calls hosted in 2026'))
  assert.ok(!paddyEmail({ awardId: 'casey-was-busy', name: 'Josh Ferguson', detail: '' }).html.includes('7 calls hosted'))
})

test('unknown award throws', () => {
  assert.throws(() => paddyEmail({ awardId: 'nope', name: 'X' }), /unknown-award/)
})

test('certificate file name is safe', () => {
  assert.equal(certificateFilename('Geet & Rebecca', paddyById('live-here')), 'Paddy-Do-You-Two-Just-Live-Here-Geet-Rebecca.jpg')
})

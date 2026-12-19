import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PADDIES, WINNER_SENDS, paddyById, certificateFilename } from '../lib/paddies.js'
import { paddyEmail } from '../lib/emails/paddyEmail.js'

test('ten Paddies to send: five from the data (Asking Claude is skipped), five voted live', () => {
  assert.equal(PADDIES.length, 10)
  assert.equal(PADDIES.filter(p => p.kind === 'data').length, 5)
  assert.equal(PADDIES.filter(p => p.kind === 'vote').length, 5)
  assert.equal(paddyById('ask-claude'), null)
})

test('every award is in the send list, and every send names real awards', () => {
  const sent = WINNER_SENDS.flatMap(w => w.awards)
  for (const p of PADDIES) assert.ok(sent.includes(p.id), p.id)
  for (const id of sent) assert.ok(paddyById(id), id)
  assert.equal(WINNER_SENDS.length, 9)
})

test('two awards make one email with both, plural copy', () => {
  const m = paddyEmail({ name: 'Geet Chahil', awards: [{ awardId: 'live-here' }, { awardId: 'had-to-say-it' }] })
  assert.match(m.subject, /^Geet, a double shipment/)
  assert.ok(m.html.includes('Do You Two Just Live Here?'))
  assert.ok(m.html.includes('Somebody Had to Say It'))
  assert.ok(m.html.includes('And you also won'))
  assert.ok(m.html.includes('Two (2) Paddies'))
  assert.ok(m.html.includes('Your official Paddies are attached'))
  assert.ok(m.text.includes('AND YOU ALSO WON'))
  assert.throws(() => paddyEmail({ name: 'X', awards: [{ awardId: 'live-here' }, { awardId: 'live-here' }] }), /duplicate-award/)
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

test('unboxing page links: slug, match rules, email button', async () => {
  const { winnerSlug, sendBySlug, unboxUrl, SITE } = await import('../lib/paddies.js')
  const { paddyEmail } = await import('../lib/emails/paddyEmail.js')
  assert.equal(winnerSlug("Casey O'Farrell"), 'casey-ofarrell')
  assert.equal(sendBySlug('geet-chahil').name, 'Geet Chahil')
  assert.equal(unboxUrl('Geet Chahil', ['had-to-say-it', 'live-here']), `${SITE}/paddies/geet-chahil`)
  assert.equal(unboxUrl('Geet Chahil', ['live-here']), null)
  assert.equal(unboxUrl('Someone Else', ['live-here']), null)
  const withLink = paddyEmail({ awards: [{ awardId: 'built-an-app' }], name: 'Dylan Smith', openUrl: `${SITE}/paddies/dylan-smith` })
  assert.match(withLink.html, /Open your package/)
  assert.match(withLink.html, /paddy-box\.gif/)
  assert.match(withLink.text, /OPEN YOUR PACKAGE: https:\/\//)
  const noLink = paddyEmail({ awards: [{ awardId: 'built-an-app' }], name: 'Dylan Smith', openUrl: 'javascript:alert(1)' })
  assert.doesNotMatch(noLink.html, /Open your package/)
})

test('jpegToPdf wraps a JPEG in a valid one-page PDF', async () => {
  const { jpegToPdf } = await import('../lib/paddyPdf.js')
  const fake = new Uint8Array([0xff, 0xd8, 1, 2, 3, 0xff, 0xd9])
  const pdf = jpegToPdf(fake, { width: 1600, height: 1200 })
  const txt = Buffer.from(pdf).toString('latin1')
  assert.ok(txt.startsWith('%PDF-1.4'))
  assert.match(txt, /\/MediaBox \[0 0 792 594\]/)
  assert.match(txt, /\/Filter \/DCTDecode \/Length 7/)
  const xref = Number(txt.match(/startxref\n(\d+)/)[1])
  assert.equal(txt.slice(xref, xref + 4), 'xref')
  const off = Number(txt.match(/xref\n0 7\n0000000000 65535 f \n(\d{10})/)[1])
  assert.equal(txt.slice(off, off + 7), '1 0 obj')
  assert.throws(() => jpegToPdf(new Uint8Array([1, 2]), { width: 1, height: 1 }), /not-jpeg/)
})

test('with an unboxing link the email gives nothing away', async () => {
  const { paddyEmail } = await import('../lib/emails/paddyEmail.js')
  const m = paddyEmail({ awards: [{ awardId: 'wrap-up' }, { awardId: 'open-source-human' }], name: "Casey O'Farrell", openUrl: 'https://www.theradpad.org/paddies/casey-ofarrell' })
  for (const body of [m.html, m.text]) {
    assert.doesNotMatch(body, /Should We Wrap Up/)
    assert.doesNotMatch(body, /Open Source Human/)
    assert.match(body, /The Rad Ones/)
  }
  const plain = paddyEmail({ awards: [{ awardId: 'wrap-up' }], name: 'Casey' })
  assert.match(plain.html, /Should We Wrap Up/)
})

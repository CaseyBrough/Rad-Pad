// The Paddy award email: an "unboxing" in one scroll. A shipping label up top,
// a tear line, then the trophy and the award. Someone who won more than one gets
// one email with every award in it. Each award's certificate rides along as an
// attachment (made in the admin, see lib/paddyCertificate.js).
//   paddyEmail({ awards: [{ awardId, detail? }], name, note })
//   paddyEmail({ awardId, detail?, name, note })   one award, same thing
// Imports carry extensions so node --test can load this file.
// Returns { subject, html, text }. Admin-typed text is escaped.

import { esc } from './layout.js'
import { paddyById, countWord, TROPHY_URL, BOX_GIF_URL, SITE } from '../paddies.js'

const SANS = "font-family:'DM Sans',Arial,Helvetica,sans-serif;"
const MONO = "font-family:'DM Mono','Courier New',monospace;"
const BEBAS = "font-family:'Bebas Neue',Impact,'Arial Narrow',sans-serif;"
const SCRIPT = "font-family:'Dancing Script','Brush Script MT',cursive;"

const row = (inner, pad = '0 36px 24px 36px') => `<tr><td style="padding:${pad};">${inner}</td></tr>`
const spacer = h => `<tr><td style="height:${h}px;line-height:${h}px;font-size:0;">&nbsp;</td></tr>`

const labelLine = (k, v) =>
  `<tr><td width="112" valign="top" style="${MONO}font-size:11px;letter-spacing:2px;text-transform:uppercase;color:#9a94ad;padding:6px 0;">${k}</td><td style="${MONO}font-size:14px;line-height:1.5;color:#F8F5FF;padding:6px 0;">${v}</td></tr>`

// A dashed "tear here" strip that separates the box from what's inside.
const tear = text =>
  `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
<td style="border-top:2px dashed #FF2D78;font-size:0;line-height:0;">&nbsp;</td>
<td width="1" style="${MONO}font-size:11px;letter-spacing:3px;text-transform:uppercase;color:#FF2D78;white-space:nowrap;padding:0 12px;">${text}</td>
<td style="border-top:2px dashed #FF2D78;font-size:0;line-height:0;">&nbsp;</td>
</tr></table>`

// One award's reveal: trophy, award line, reason, stat.
function revealBlock({ award, line }, trophyUrl, first) {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
<tr><td align="center" style="padding:0 0 8px 0;"><img src="${esc(trophyUrl)}" width="${first ? 260 : 200}" alt="The Paddy: a gold winged statuette in pink sunglasses holding a VHS tape overhead, on a black marble base" style="display:block;width:${first ? 260 : 200}px;max-width:70%;height:auto;border:0;border-radius:10px;"></td></tr>
<tr><td align="center" style="${MONO}font-size:11px;letter-spacing:3px;text-transform:uppercase;color:#00F5E4;padding:18px 0 10px 0;">The Paddies · Award ${esc(award.no)} · ${award.kind === 'vote' ? 'Voted by the room' : 'Decided by the data'}</td></tr>
<tr><td align="center" style="${SCRIPT}font-size:30px;line-height:1.2;color:#F8F5FF;padding:0 0 6px 0;">${first ? 'You won' : 'And you also won'}</td></tr>
<tr><td align="center" style="${BEBAS}font-size:46px;line-height:1.05;letter-spacing:1px;color:#FF2D78;text-shadow:0 0 18px rgba(255,45,120,0.65);padding:0 8px;">${esc(award.name)}</td></tr>
<tr><td align="center" style="${SANS}font-size:16px;line-height:1.6;color:#D8D4E8;padding:14px 12px 0 12px;">${esc(award.reason)}</td></tr>
${line ? `<tr><td align="center" style="padding:18px 0 0 0;"><span style="display:inline-block;${MONO}font-size:12px;letter-spacing:1px;color:#00F5E4;border:1px solid rgba(0,245,228,0.45);border-radius:999px;padding:7px 14px;">${esc(line)}</span></td></tr>` : ''}
</table>`
}

// The box GIF (it wobbles) and a button, both linking to the unboxing page.
function openBlock(url) {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
<tr><td align="center"><a href="${esc(url)}" style="text-decoration:none;"><img src="${esc(BOX_GIF_URL)}" width="520" alt="A neon gift box with a cyan bow, labeled Paddy Post, Fragile. Tap to open." style="display:block;width:520px;max-width:100%;height:auto;border:0;border-radius:12px;"></a></td></tr>
<tr><td align="center" style="padding:22px 0 0 0;"><a href="${esc(url)}" style="display:inline-block;${BEBAS}font-size:24px;letter-spacing:2px;color:#0D0A0E;background-color:#FF2D78;border-radius:999px;padding:13px 34px;text-decoration:none;">Open your package</a></td></tr>
</table>`
}

export function paddyEmail({ awards, awardId, detail, name, first, note, openUrl, trophyUrl = TROPHY_URL } = {}) {
  const picks = (Array.isArray(awards) && awards.length ? awards : [{ awardId, detail }]).map(a => {
    const award = paddyById(a && a.awardId)
    if (!award) throw new Error('unknown-award')
    return { award, line: String(a.detail == null ? award.detail : a.detail).trim() }
  })
  if (new Set(picks.map(p => p.award.id)).size !== picks.length) throw new Error('duplicate-award')
  const many = picks.length > 1
  const fullName = String(name || '').trim()
  const firstName = String(first || fullName.split(/\s+/)[0] || '').trim() || 'there'
  const extra = String(note || '').trim()
  const open = /^https:\/\//.test(String(openUrl || '')) ? String(openUrl) : ''

  const subject = many
    ? `${firstName}, a double shipment from The Paddies just arrived`
    : `${firstName}, a package from The Paddies just arrived`
  const preheader = `Handle with care. Contents: ${countWord(picks.length).toLowerCase()}. Do not open at your desk.`

  const label = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#1A1622" style="background-color:#1A1622;border:2px dashed rgba(0,245,228,0.55);border-radius:12px;">
<tr><td style="padding:20px 22px 8px 22px;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
    <td style="${MONO}font-size:11px;letter-spacing:3px;text-transform:uppercase;color:#00F5E4;">Priority overnight · Paddy Post</td>
    <td align="right"><span style="display:inline-block;${MONO}font-size:11px;letter-spacing:2px;text-transform:uppercase;color:#FF2D78;border:2px solid #FF2D78;border-radius:4px;padding:4px 8px;">${many ? 'Heavy' : 'Fragile'}</span></td>
  </tr></table>
</td></tr>
<tr><td style="padding:4px 22px 18px 22px;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
    ${labelLine('Ship to', esc(fullName || firstName))}
    ${labelLine('From', 'The Rad Ones<br>The Basement')}
    ${labelLine('Contents', `${countWord(picks.length)}. Gold-ish.`)}
    ${labelLine('Handling', many ? 'Lift with your legs. Do not open at your desk. Do open in front of witnesses.' : 'Do not bend. Do not open at your desk. Do open in front of witnesses.')}
  </table>
</td></tr>
</table>`

  const reveal = picks.map((pk, i) => revealBlock(pk, trophyUrl, i === 0)).join(`<div style="height:36px;line-height:36px;font-size:0;">&nbsp;</div>`)

  const noteBlock = extra
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#1A1622" style="background-color:#1A1622;border:1px solid #2a2433;border-radius:12px;"><tr><td style="padding:20px 22px;${SANS}font-size:16px;line-height:1.7;color:#D8D4E8;">
<div style="${MONO}font-size:11px;letter-spacing:2px;text-transform:uppercase;color:#FF2D78;padding-bottom:10px;">A word from the committee</div>${esc(extra).replace(/\n/g, '<br>')}</td></tr></table>`
    : ''

  const attached = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#1A1622" style="background-color:#1A1622;border:1px solid rgba(0,245,228,0.35);border-radius:12px;"><tr><td style="padding:20px 22px;${SANS}font-size:15px;line-height:1.6;color:#D8D4E8;">
<div style="${MONO}font-size:11px;letter-spacing:2px;text-transform:uppercase;color:#00F5E4;padding-bottom:10px;">${many ? 'Your official Paddies are attached' : 'Your official Paddy is attached'}</div>
${open ? 'Open the box first. It’s more fun that way. Then print it, frame it, make it your LinkedIn banner. We can’t stop you.' : 'Print it. Frame it. Make it your LinkedIn banner. Hang it next to the real awards and let guests figure out which is which. We can’t stop you.'}</td></tr></table>`

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="dark light">
<meta name="supported-color-schemes" content="dark light">
<title>${esc(subject)}</title>
<link href="https://fonts.googleapis.com/css2?family=Dancing+Script:wght@700&family=Bebas+Neue&family=DM+Sans:wght@400;500&family=DM+Mono&display=swap" rel="stylesheet">
</head>
<body style="margin:0;padding:0;background-color:#0D0A0E;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:#0D0A0E;">${esc(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#0D0A0E" style="background-color:#0D0A0E;">
<tr><td align="center" style="padding:32px 16px;">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;">
  <tr><td align="center" style="padding:8px 0 24px 0;">
    <div style="${SCRIPT}font-size:46px;line-height:1.1;color:#FF2D78;text-shadow:0 0 24px rgba(255,45,120,0.7);">The Rad Pad</div>
    <div style="${MONO}font-size:11px;letter-spacing:3px;text-transform:uppercase;color:#D8D4E8;padding-top:6px;">The Paddies · Special delivery</div>
  </td></tr>
  <tr><td bgcolor="#13101A" style="background-color:#13101A;border:1px solid #2a2433;border-radius:16px;padding:0;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
      <tr><td height="4" style="height:4px;line-height:4px;font-size:0;border-radius:16px 16px 0 0;background-color:#FF2D78;background-image:linear-gradient(90deg,#FF2D78,#00F5E4);">&nbsp;</td></tr>
      ${row(`<div style="${MONO}font-size:11px;letter-spacing:3px;text-transform:uppercase;color:#00F5E4;padding-bottom:12px;">Package for ${esc(firstName)}</div>
<div style="${BEBAS}font-size:40px;line-height:1.05;letter-spacing:1px;color:#F8F5FF;">Something came for you</div>`, '36px 36px 20px 36px')}
      ${row(label)}
      ${row(`<div style="${SANS}font-size:16px;line-height:1.7;color:#D8D4E8;">Our committee (it is technically a committee) reviewed the year. The data was consulted. The chat was counted. ${many ? 'Two decisions were made, and they both have your name on them.' : 'A decision was made, and it has your name on it.'}</div>`)}
      ${row(`<div style="${SANS}font-size:16px;line-height:1.7;color:#D8D4E8;">Go ahead. Open it.</div>`, open ? '0 36px 20px 36px' : '0 36px 28px 36px')}
      ${open ? row(openBlock(open), '0 28px 32px 28px') : row(tear('Tear here'), '0 24px 32px 24px') + row(reveal, '0 28px 32px 28px')}
      ${noteBlock ? row(noteBlock) : ''}
      ${row(attached)}
      ${row(`<div style="${SANS}font-size:16px;line-height:1.7;color:#D8D4E8;">Congrats, and thanks for making year one what it was. Here’s to year two.</div>
<div style="${SCRIPT}font-size:26px;color:#FF2D78;padding-top:10px;">The Rad Ones</div>`, '0 36px 12px 36px')}
      ${spacer(20)}
    </table>
  </td></tr>
  <tr><td align="center" style="padding:22px 12px 8px 12px;${SANS}font-size:12px;line-height:1.6;color:#9a94ad;">
    You’re getting this because you won a Paddy at The Rad Pad’s Year One call. Not real gold. Very real basement.<br><a href="${SITE}" style="color:#9a94ad;">theradpad.org</a>
  </td></tr>
</table>
</td></tr>
</table>
</body>
</html>
`

  const text = `${subject}.

SHIP TO: ${fullName || firstName}
FROM: The Rad Ones, The Basement
CONTENTS: ${countWord(picks.length)}. Gold-ish.
HANDLING: Do not open at your desk.
${open ? `\nOPEN YOUR PACKAGE: ${open}\n` : ''}
Our committee (it is technically a committee) reviewed the year. The data was consulted. The chat was counted. ${many ? 'Two decisions were made, and they both have your name on them.' : 'A decision was made, and it has your name on it.'}

${open ? '' : `- - - - - - - TEAR HERE - - - - - - -
${picks.map((pk, i) => `
${i ? 'AND YOU ALSO WON' : 'YOU WON'}
${pk.award.name}
${pk.award.reason}${pk.line ? `\n${pk.line}` : ''}
`).join('')}`}${extra ? `\nA word from the committee:\n${extra}\n` : ''}
Your official ${many ? 'Paddies are' : 'Paddy is'} attached.${open ? ' Open the box first.' : ''} Print it. Frame it. Make it your LinkedIn banner. We can't stop you.

Congrats, and thanks for making year one what it was. Here's to year two.
The Rad Ones
${SITE}
`
  return { subject, html, text }
}

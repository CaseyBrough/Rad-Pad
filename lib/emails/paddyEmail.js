// The Paddy award email: an "unboxing" in one scroll. A shipping label up top,
// a tear line, then the trophy and the award. The winner's certificate rides
// along as an attachment (made in the admin, see lib/paddyCertificate.js).
// Imports carry extensions so node --test can load this file.
// Returns { subject, html, text }. Admin-typed text is escaped.

import { esc } from './layout.js'
import { paddyById, TROPHY_URL, SITE } from '../paddies.js'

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

export function paddyEmail({ awardId, name, first, detail, note, trophyUrl = TROPHY_URL } = {}) {
  const award = paddyById(awardId)
  if (!award) throw new Error('unknown-award')
  const fullName = String(name || '').trim()
  const firstName = String(first || fullName.split(/\s+/)[0] || '').trim() || 'there'
  const line = String(detail == null ? award.detail : detail).trim()
  const extra = String(note || '').trim()

  const subject = `${firstName}, a package from The Paddies just arrived`
  const preheader = 'Handle with care. Contents: one (1) Paddy. Do not open at your desk.'

  const label = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#1A1622" style="background-color:#1A1622;border:2px dashed rgba(0,245,228,0.55);border-radius:12px;">
<tr><td style="padding:20px 22px 8px 22px;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
    <td style="${MONO}font-size:11px;letter-spacing:3px;text-transform:uppercase;color:#00F5E4;">Priority overnight · Paddy Post</td>
    <td align="right"><span style="display:inline-block;${MONO}font-size:11px;letter-spacing:2px;text-transform:uppercase;color:#FF2D78;border:2px solid #FF2D78;border-radius:4px;padding:4px 8px;">Fragile</span></td>
  </tr></table>
</td></tr>
<tr><td style="padding:4px 22px 18px 22px;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
    ${labelLine('Ship to', esc(fullName || firstName))}
    ${labelLine('From', 'The Rad Pad Awards Committee<br>The Basement')}
    ${labelLine('Contents', 'One (1) Paddy. Gold-ish.')}
    ${labelLine('Handling', 'Do not bend. Do not open at your desk. Do open in front of witnesses.')}
  </table>
</td></tr>
</table>`

  const reveal = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
<tr><td align="center" style="padding:0 0 8px 0;"><img src="${esc(trophyUrl)}" width="260" alt="The Paddy: a gold winged statuette in pink sunglasses holding a VHS tape overhead, on a black marble base" style="display:block;width:260px;max-width:70%;height:auto;border:0;border-radius:10px;"></td></tr>
<tr><td align="center" style="${MONO}font-size:11px;letter-spacing:3px;text-transform:uppercase;color:#00F5E4;padding:18px 0 10px 0;">The Paddies · Award ${esc(award.no)} · ${award.kind === 'vote' ? 'Voted by the room' : 'Decided by the data'}</td></tr>
<tr><td align="center" style="${SCRIPT}font-size:30px;line-height:1.2;color:#F8F5FF;padding:0 0 6px 0;">You won</td></tr>
<tr><td align="center" style="${BEBAS}font-size:46px;line-height:1.05;letter-spacing:1px;color:#FF2D78;text-shadow:0 0 18px rgba(255,45,120,0.65);padding:0 8px;">${esc(award.name)}</td></tr>
<tr><td align="center" style="${SANS}font-size:16px;line-height:1.6;color:#D8D4E8;padding:14px 12px 0 12px;">${esc(award.reason)}</td></tr>
${line ? `<tr><td align="center" style="padding:18px 0 0 0;"><span style="display:inline-block;${MONO}font-size:12px;letter-spacing:1px;color:#00F5E4;border:1px solid rgba(0,245,228,0.45);border-radius:999px;padding:7px 14px;">${esc(line)}</span></td></tr>` : ''}
</table>`

  const noteBlock = extra
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#1A1622" style="background-color:#1A1622;border:1px solid #2a2433;border-radius:12px;"><tr><td style="padding:20px 22px;${SANS}font-size:16px;line-height:1.7;color:#D8D4E8;">
<div style="${MONO}font-size:11px;letter-spacing:2px;text-transform:uppercase;color:#FF2D78;padding-bottom:10px;">A word from the committee</div>${esc(extra).replace(/\n/g, '<br>')}</td></tr></table>`
    : ''

  const attached = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#1A1622" style="background-color:#1A1622;border:1px solid rgba(0,245,228,0.35);border-radius:12px;"><tr><td style="padding:20px 22px;${SANS}font-size:15px;line-height:1.6;color:#D8D4E8;">
<div style="${MONO}font-size:11px;letter-spacing:2px;text-transform:uppercase;color:#00F5E4;padding-bottom:10px;">Your official Paddy is attached</div>
Print it. Frame it. Make it your LinkedIn banner. Hang it next to the real awards and let guests figure out which is which. We can’t stop you.</td></tr></table>`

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
      ${row(`<div style="${SANS}font-size:16px;line-height:1.7;color:#D8D4E8;">Our committee (it is technically a committee) reviewed the year. The data was consulted. The chat was counted. A decision was made, and it has your name on it.</div>`)}
      ${row(`<div style="${SANS}font-size:16px;line-height:1.7;color:#D8D4E8;">Go ahead. Open it.</div>`, '0 36px 28px 36px')}
      ${row(tear('Tear here'), '0 24px 32px 24px')}
      ${row(reveal, '0 28px 32px 28px')}
      ${noteBlock ? row(noteBlock) : ''}
      ${row(attached)}
      ${row(`<div style="${SANS}font-size:16px;line-height:1.7;color:#D8D4E8;">Congrats, and thanks for making year one what it was. Here’s to year two.</div>
<div style="${SCRIPT}font-size:26px;color:#FF2D78;padding-top:10px;">The Rad Pad Awards Committee</div>`, '0 36px 12px 36px')}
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

  const text = `${firstName}, a package from The Paddies just arrived.

SHIP TO: ${fullName || firstName}
FROM: The Rad Pad Awards Committee, The Basement
CONTENTS: One (1) Paddy. Gold-ish.
HANDLING: Do not bend. Do not open at your desk.

Our committee (it is technically a committee) reviewed the year. The data was consulted. The chat was counted. A decision was made, and it has your name on it.

- - - - - - - TEAR HERE - - - - - - -

YOU WON
${award.name}
${award.reason}
${line ? `\n${line}\n` : ''}${extra ? `\nA word from the committee:\n${extra}\n` : ''}
Your official Paddy is attached. Print it. Frame it. Make it your LinkedIn banner. We can't stop you.

Congrats, and thanks for making year one what it was. Here's to year two.
The Rad Pad Awards Committee
${SITE}
`
  return { subject, html, text }
}

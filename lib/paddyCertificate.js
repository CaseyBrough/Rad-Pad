// Draws a winner's Paddy certificate (1600x1200 JPEG, or `scale` times that) in the browser.
// Exports CERT_W/CERT_H for callers that need the pixel size.
// The admin makes it, previews it, and sends it with the award email as the
// attachment. Browser only: uses <canvas>, the page's fonts and /paddy-trophy-full.jpg.

import { CEREMONY_DATE } from './paddies.js'

const W = 1600
const H = 1200
export const CERT_W = W
export const CERT_H = H
const FONTS_HREF = 'https://fonts.googleapis.com/css2?family=Dancing+Script:wght@700&family=Bebas+Neue&family=DM+Sans:wght@400;500&family=DM+Mono&display=swap'

async function ensureFonts() {
  if (!document.querySelector(`link[href="${FONTS_HREF}"]`)) {
    const l = document.createElement('link')
    l.rel = 'stylesheet'
    l.href = FONTS_HREF
    document.head.appendChild(l)
    await new Promise(r => { l.onload = r; l.onerror = r; setTimeout(r, 4000) })
  }
  await Promise.all(['48px "Bebas Neue"', '700 48px "Dancing Script"', '24px "DM Sans"', '24px "DM Mono"'].map(f => document.fonts.load(f).catch(() => null)))
}

let trophy
function loadTrophy() {
  if (!trophy) {
    trophy = new Promise((resolve, reject) => {
      const img = new Image()
      img.onload = () => resolve(img)
      img.onerror = () => { trophy = null; reject(new Error('trophy-image')) }
      img.src = '/paddy-trophy-full.jpg'
    })
  }
  return trophy
}

// Shrinks the font until the text fits `max` px wide; returns the size used.
function fit(ctx, text, font, size, max, min = 24) {
  let s = size
  for (; s > min; s -= 2) { ctx.font = font(s); if (ctx.measureText(text).width <= max) break }
  ctx.font = font(s)
  return s
}

// Word-wraps into at most `lines` lines of `max` px.
function wrap(ctx, text, max, lines) {
  const out = []
  let cur = ''
  for (const w of String(text).split(/\s+/)) {
    const next = cur ? `${cur} ${w}` : w
    if (ctx.measureText(next).width > max && cur) { out.push(cur); cur = w } else cur = next
  }
  if (cur) out.push(cur)
  return out.slice(0, lines)
}

function glow(ctx, color, blur, draw) {
  ctx.save(); ctx.shadowColor = color; ctx.shadowBlur = blur; draw(); ctx.restore(); draw()
}

export async function drawCertificate({ name, award, detail, scale = 1, quality = 0.88 }) {
  await ensureFonts()
  const img = await loadTrophy()
  const c = document.createElement('canvas')
  c.width = W * scale; c.height = H * scale
  const ctx = c.getContext('2d')
  ctx.scale(scale, scale)

  // Ground
  ctx.fillStyle = '#0D0A0E'; ctx.fillRect(0, 0, W, H)
  const g = ctx.createRadialGradient(470, 600, 40, 470, 600, 700)
  g.addColorStop(0, 'rgba(255,45,120,0.22)'); g.addColorStop(1, 'rgba(255,45,120,0)')
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H)

  // Neon frame: pink outer tube, cyan inner line
  ctx.lineWidth = 6
  glow(ctx, '#FF2D78', 28, () => { ctx.strokeStyle = '#FF2D78'; ctx.strokeRect(40, 40, W - 80, H - 80) })
  ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(0,245,228,0.7)'; ctx.strokeRect(62, 62, W - 124, H - 124)

  // Trophy, left: crop the art's top 1450px (trophy + base), fit to 860 tall
  const sh = Math.min(img.height, img.width * 1.6)
  const dh = 900, dw = dh * (img.width / sh)
  ctx.drawImage(img, 0, 0, img.width, sh, 120, (H - dh) / 2, dw, dh)

  // Text column
  const x = 760, maxW = W - x - 130
  ctx.textBaseline = 'alphabetic'
  ctx.fillStyle = '#00F5E4'; ctx.font = '22px "DM Mono", monospace'
  ctx.fillText('THE PADDIES  ·  THE 1ST ANNUAL RAD PAD AWARDS', x, 190)

  ctx.font = '700 64px "Dancing Script", cursive'
  glow(ctx, 'rgba(255,45,120,0.9)', 24, () => { ctx.fillStyle = '#FF2D78'; ctx.fillText('The Rad Pad', x, 270) })

  ctx.fillStyle = '#D8D4E8'; ctx.font = '28px "DM Sans", sans-serif'
  ctx.fillText('This certifies that', x, 370)

  fit(ctx, name, s => `${s}px "Bebas Neue", Impact, sans-serif`, 132, maxW, 60)
  ctx.fillStyle = '#F8F5FF'; ctx.fillText(name, x, 495)

  ctx.fillStyle = '#D8D4E8'; ctx.font = '28px "DM Sans", sans-serif'
  ctx.fillText('has been awarded', x, 560)

  // Award name in neon, up to two lines
  ctx.font = '76px "Bebas Neue", Impact, sans-serif'
  let lines = wrap(ctx, award.name, maxW, 3)
  let size = 76
  while (lines.length > 2 && size > 48) { size -= 4; ctx.font = `${size}px "Bebas Neue", Impact, sans-serif`; lines = wrap(ctx, award.name, maxW, 3) }
  let y = 560 + size + 10
  for (const l of lines.slice(0, 2)) {
    glow(ctx, 'rgba(255,45,120,0.85)', 22, () => { ctx.fillStyle = '#FF2D78'; ctx.fillText(l, x, y) })
    y += size * 1.02
  }

  ctx.fillStyle = '#D8D4E8'; ctx.font = 'italic 26px "DM Sans", sans-serif'
  y += 14
  for (const l of wrap(ctx, award.reason, maxW, 3)) { ctx.fillText(l, x, y); y += 38 }

  if (detail) {
    ctx.font = '22px "DM Mono", monospace'
    const t = detail.length > 60 ? `${detail.slice(0, 58)}…` : detail
    const tw = ctx.measureText(t).width
    y += 18
    ctx.strokeStyle = 'rgba(0,245,228,0.6)'; ctx.lineWidth = 2
    ctx.beginPath(); ctx.roundRect(x, y - 30, tw + 40, 46, 23); ctx.stroke()
    ctx.fillStyle = '#00F5E4'; ctx.fillText(t, x + 20, y + 1)
  }

  // Signature line
  ctx.strokeStyle = 'rgba(248,245,255,0.35)'; ctx.lineWidth = 2
  ctx.beginPath(); ctx.moveTo(x, 1010); ctx.lineTo(x + 360, 1010); ctx.stroke()
  ctx.beginPath(); ctx.moveTo(x + 420, 1010); ctx.lineTo(x + maxW, 1010); ctx.stroke()
  ctx.font = '700 40px "Dancing Script", cursive'; ctx.fillStyle = '#F8F5FF'
  ctx.fillText('The Committee', x + 10, 995)
  ctx.font = '26px "Bebas Neue", Impact, sans-serif'; ctx.fillStyle = '#F8F5FF'
  ctx.fillText(CEREMONY_DATE.toUpperCase(), x + 430, 995)
  ctx.font = '18px "DM Mono", monospace'; ctx.fillStyle = '#9a94ad'
  ctx.fillText('AWARDS COMMITTEE (OF ONE)', x, 1042)
  ctx.fillText('YEAR ONE CALL', x + 420, 1042)
  ctx.fillText('NOT REAL GOLD. VERY REAL BASEMENT.', x, 1100)

  return c.toDataURL('image/jpeg', quality)
}

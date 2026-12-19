import Head from 'next/head'
import { useEffect, useRef, useState } from 'react'
import { WINNER_SENDS, winnerSlug, sendBySlug, paddyById } from '../../lib/paddies'

// The Paddy unboxing page, linked from each winner's award email.
// Tap the box: it shakes, the lid flies, confetti, the trophy rises and the
// award reveals. Won two? The box has a second one in it. The certificate is
// drawn on the page (same art as the email attachment) with a download button.
// Public on purpose (see PUBLIC_ROUTES in _app.js): no login between a winner
// and their trophy. noindex so it stays out of search.

export async function getStaticPaths() {
  return { paths: WINNER_SENDS.map(w => ({ params: { slug: winnerSlug(w.name) } })), fallback: false }
}

export async function getStaticProps({ params }) {
  const w = sendBySlug(params.slug)
  if (!w) return { notFound: true }
  const awards = w.awards.map(paddyById).filter(Boolean)
  return { props: { name: w.name, awards } }
}

const COLORS = ['#FF2D78', '#00F5E4', '#F8F5FF', '#FFD36E', '#FF2D78', '#00F5E4']

// Small confetti burst on a full-screen canvas. Returns nothing; cleans itself up.
function burst(canvas, originY = 0.55) {
  if (!canvas) return
  const ctx = canvas.getContext('2d')
  const dpr = window.devicePixelRatio || 1
  const w = canvas.clientWidth, h = canvas.clientHeight
  canvas.width = w * dpr; canvas.height = h * dpr
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  const parts = Array.from({ length: 160 }, () => {
    const a = -Math.PI / 2 + (Math.random() - 0.5) * 1.9
    const v = 7 + Math.random() * 9
    return { x: w / 2, y: h * originY, vx: Math.cos(a) * v, vy: Math.sin(a) * v, r: Math.random() * Math.PI, vr: (Math.random() - 0.5) * 0.3, s: 5 + Math.random() * 7, c: COLORS[(Math.random() * COLORS.length) | 0], life: 0 }
  })
  let frame
  const tick = () => {
    ctx.clearRect(0, 0, w, h)
    let alive = 0
    for (const p of parts) {
      p.life++; p.vy += 0.22; p.vx *= 0.99; p.x += p.vx; p.y += p.vy; p.r += p.vr
      if (p.y > h + 20) continue
      alive++
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.r)
      ctx.globalAlpha = Math.max(0, 1 - p.life / 220)
      ctx.fillStyle = p.c; ctx.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2)
      ctx.restore()
    }
    if (alive && parts[0].life < 240) frame = requestAnimationFrame(tick)
    else ctx.clearRect(0, 0, w, h)
  }
  tick()
  return () => cancelAnimationFrame(frame)
}

export default function PaddyUnboxing({ name, awards }) {
  const first = name.split(/\s+/)[0]
  // stage: 'closed' -> 'opening' -> 'open'
  const [stage, setStage] = useState('closed')
  const [shown, setShown] = useState(0) // how many awards revealed
  const [certs, setCerts] = useState([])
  const confetti = useRef(null)
  const reduced = useRef(false)

  useEffect(() => { reduced.current = window.matchMedia('(prefers-reduced-motion: reduce)').matches }, [])

  function open() {
    if (stage !== 'closed') return
    setStage('opening')
    setTimeout(() => {
      setStage('open'); setShown(1)
      if (!reduced.current) burst(confetti.current)
    }, reduced.current ? 0 : 900)
  }

  function more() {
    setShown(n => n + 1)
    setTimeout(() => {
      const list = document.querySelectorAll('.pd-award')
      const last = list[list.length - 1]
      if (last) last.scrollIntoView({ behavior: reduced.current ? 'auto' : 'smooth', block: 'start' })
      if (!reduced.current) burst(confetti.current, 0.4)
    }, 150)
  }

  const allShown = shown >= awards.length

  // Draw the certificates once everything is revealed.
  useEffect(() => {
    if (!allShown || certs.length) return
    let gone = false
    import('../../lib/paddyCertificate').then(async ({ drawCertificate }) => {
      const out = []
      for (const award of awards) {
        try { out.push({ award, src: await drawCertificate({ name, award, detail: award.detail }) }) } catch { /* skip */ }
      }
      if (!gone) setCerts(out)
    })
    return () => { gone = true }
  }, [allShown]) // eslint-disable-line react-hooks/exhaustive-deps

  function save(href, filename) {
    const a = document.createElement('a')
    a.href = href
    a.download = filename
    document.body.appendChild(a); a.click(); a.remove()
  }

  const fileBase = c => `Paddy-${c.award.id}-${winnerSlug(name)}`

  function downloadJpg(c) { save(c.src, `${fileBase(c)}.jpg`) }

  // Print-ready PDF: the certificate redrawn at 2x (3200x2400, ~290 dpi on an 11 inch page).
  async function downloadPdf(c) {
    const [{ drawCertificate, CERT_W, CERT_H }, { jpegToPdf, dataUrlBytes }] = await Promise.all([
      import('../../lib/paddyCertificate'), import('../../lib/paddyPdf'),
    ])
    const big = await drawCertificate({ name, award: c.award, detail: c.award.detail, scale: 2, quality: 0.92 })
    const pdf = jpegToPdf(dataUrlBytes(big), { width: CERT_W * 2, height: CERT_H * 2 })
    const url = URL.createObjectURL(new Blob([pdf], { type: 'application/pdf' }))
    save(url, `${fileBase(c)}.pdf`)
    setTimeout(() => URL.revokeObjectURL(url), 10000)
  }

  const many = awards.length > 1

  return (
    <>
      <Head>
        <title>{`A package for ${first} · The Paddies`}</title>
        <meta name="robots" content="noindex,nofollow" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <link href="https://fonts.googleapis.com/css2?family=Dancing+Script:wght@700&family=Bebas+Neue&family=DM+Sans:wght@400;500&family=DM+Mono&display=swap" rel="stylesheet" />
      </Head>
      <style dangerouslySetInnerHTML={{ __html: CSS }} />
      <main className="pd">
        <canvas ref={confetti} className="pd-confetti" aria-hidden="true" />
        <div className="pd-top">
          <div className="pd-word">The Rad Pad</div>
          <div className="pd-mono">The Paddies · Special delivery</div>
        </div>

        {stage !== 'open' && (
          <section className="pd-stage">
            <div className="pd-mono pd-cyan">Package for {first}</div>
            <h1 className="pd-bebas">{many ? 'This one’s heavy' : 'Something came for you'}</h1>
            <button className={`pd-box ${stage === 'opening' ? 'is-opening' : ''}`} onClick={open} aria-label="Open your package">
              <span className="pd-glow" />
              <span className="pd-lid"><span className="pd-bow pd-bow-l" /><span className="pd-bow pd-bow-r" /><span className="pd-ribbon" /></span>
              <span className="pd-body">
                <span className="pd-ribbon" />
                <span className="pd-label">
                  <span>Paddy Post</span>
                  <b>{many ? 'Heavy' : 'Fragile'}</b>
                </span>
              </span>
            </button>
            <div className="pd-mono pd-hint">{stage === 'opening' ? 'Stand back…' : 'Tap the box to open'}</div>
          </section>
        )}

        {stage === 'open' && (
          <section className="pd-reveal">
            {awards.slice(0, shown).map((a, i) => (
              <article className="pd-award" key={a.id}>
                <div className="pd-trophy-wrap"><div className="pd-rays" /><img className="pd-trophy" src="/paddy-trophy.jpg" alt="The Paddy: a gold winged statuette in pink sunglasses holding a VHS tape overhead" /></div>
                <div className="pd-mono pd-cyan pd-in pd-d1">Award {a.no} · {a.kind === 'vote' ? 'Voted by the room' : 'Decided by the data'}</div>
                <div className="pd-script pd-in pd-d2">{i === 0 ? `${first}, you won` : 'And you also won'}</div>
                <h2 className="pd-bebas pd-pink pd-in pd-d3">{a.name}</h2>
                <p className="pd-in pd-d4">{a.reason}</p>
                {a.detail && <span className="pd-pill pd-in pd-d5">{a.detail}</span>}
              </article>
            ))}

            {!allShown && (
              <button className="pd-btn pd-in pd-d6" onClick={more}>Wait. There’s more in the box.</button>
            )}

            {allShown && (
              <div className="pd-certs pd-in pd-d6">
                <div className="pd-mono pd-cyan">{many ? 'Your official certificates' : 'Your official certificate'}</div>
                {!certs.length && <div className="pd-mono pd-dim">Printing…</div>}
                {certs.map(c => (
                  <div className="pd-cert" key={c.award.id}>
                    <img src={c.src} alt={`Paddy certificate: ${c.award.name}, awarded to ${name}`} />
                    <div className="pd-row">
                      <button className="pd-btn" onClick={() => downloadPdf(c)}>Download PDF</button>
                      <button className="pd-btn pd-btn-ghost" onClick={() => downloadJpg(c)}>Image</button>
                    </div>
                  </div>
                ))}
                <p className="pd-dim">The PDF is print-ready. Frame it. Make it your LinkedIn banner. We can’t stop you.</p>
                <div className="pd-script pd-pink pd-sign">The Rad Pad Awards Committee</div>
              </div>
            )}
          </section>
        )}

        <footer className="pd-foot">Not real gold. Very real basement.</footer>
      </main>
    </>
  )
}

const CSS = `
.pd{min-height:100vh;background:#0D0A0E radial-gradient(ellipse at 50% 35%,rgba(255,45,120,.16),transparent 60%);color:#F8F5FF;font-family:'DM Sans',Arial,sans-serif;text-align:center;padding:28px 18px 40px;overflow-x:hidden;position:relative}
.pd-confetti{position:fixed;inset:0;width:100vw;height:100vh;pointer-events:none;z-index:5}
.pd-word{font-family:'Dancing Script',cursive;font-size:44px;color:#FF2D78;text-shadow:0 0 24px rgba(255,45,120,.7)}
.pd-mono{font-family:'DM Mono',monospace;font-size:11px;letter-spacing:3px;text-transform:uppercase;color:#D8D4E8}
.pd-cyan{color:#00F5E4}.pd-pink{color:#FF2D78;text-shadow:0 0 18px rgba(255,45,120,.6)}.pd-dim{color:#9a94ad}
.pd-bebas{font-family:'Bebas Neue',Impact,sans-serif;font-weight:400;letter-spacing:1px;line-height:1.05;margin:10px 0 0}
.pd-script{font-family:'Dancing Script',cursive;font-size:32px}
.pd-stage h1{font-size:44px}
.pd-top{margin-bottom:28px}
.pd-stage{display:flex;flex-direction:column;align-items:center;padding-top:4vh}
.pd-hint{margin-top:26px;animation:pd-blink 1.6s ease-in-out infinite}
@keyframes pd-blink{50%{opacity:.35}}

.pd-box{position:relative;width:220px;height:230px;margin-top:44px;background:none;border:0;cursor:pointer;padding:0;animation:pd-wobble 2.4s ease-in-out infinite;-webkit-tap-highlight-color:transparent}
.pd-box:focus-visible{outline:2px dashed #00F5E4;outline-offset:14px}
.pd-body{position:absolute;left:14px;right:14px;bottom:0;height:160px;background:linear-gradient(160deg,#2a1530,#1A1622);border:3px solid #FF2D78;border-radius:8px;box-shadow:0 0 28px rgba(255,45,120,.55),inset 0 0 22px rgba(255,45,120,.2)}
.pd-lid{position:absolute;left:0;right:0;top:44px;height:42px;background:linear-gradient(160deg,#33193a,#221a2c);border:3px solid #FF2D78;border-radius:8px;box-shadow:0 0 24px rgba(255,45,120,.55);z-index:2;transform-origin:30% 100%}
.pd-ribbon{position:absolute;top:0;bottom:0;left:50%;width:22px;margin-left:-11px;background:#00F5E4;box-shadow:0 0 14px rgba(0,245,228,.8)}
.pd-bow{position:absolute;top:-34px;width:46px;height:34px;border:6px solid #00F5E4;border-radius:50% 50% 10% 50%;box-shadow:0 0 14px rgba(0,245,228,.7)}
.pd-bow-l{left:50%;margin-left:-48px;transform:rotate(-18deg)}
.pd-bow-r{left:50%;margin-left:2px;transform:rotate(18deg) scaleX(-1)}
.pd-label{position:absolute;left:14px;bottom:16px;width:96px;padding:6px 8px;background:#F4F3EF;color:#0D0A0E;border-radius:3px;font-family:'DM Mono',monospace;font-size:9px;letter-spacing:1px;text-transform:uppercase;text-align:left;display:flex;flex-direction:column;gap:3px;transform:rotate(-4deg);z-index:1}
.pd-label b{color:#FF2D78;border:2px solid #FF2D78;border-radius:3px;padding:1px 4px;align-self:flex-start;font-size:10px}
.pd-glow{position:absolute;left:50%;top:80px;width:10px;height:10px;margin-left:-5px;border-radius:50%;background:#fff;opacity:0;box-shadow:0 0 60px 30px rgba(0,245,228,.8),0 0 120px 70px rgba(255,45,120,.6)}
@keyframes pd-wobble{0%,70%,100%{transform:rotate(0)}74%{transform:rotate(-4deg)}78%{transform:rotate(4deg)}82%{transform:rotate(-3deg)}86%{transform:rotate(2deg)}90%{transform:rotate(0)}}
.pd-box.is-opening{animation:pd-shake .5s linear 1}
.pd-box.is-opening .pd-lid{animation:pd-lid .55s .45s cubic-bezier(.2,.8,.3,1) forwards}
.pd-box.is-opening .pd-glow{animation:pd-flash .6s .45s ease-out forwards}
@keyframes pd-shake{0%,100%{transform:translate(0)}10%{transform:translate(-6px,2px) rotate(-5deg)}20%{transform:translate(6px,-2px) rotate(5deg)}30%{transform:translate(-7px,1px) rotate(-6deg)}40%{transform:translate(7px,-1px) rotate(6deg)}50%{transform:translate(-5px,2px) rotate(-4deg)}60%{transform:translate(5px,0) rotate(4deg)}70%{transform:translate(-3px,1px) rotate(-2deg)}80%{transform:translate(3px,0) rotate(2deg)}}
@keyframes pd-lid{to{transform:translate(70px,-240px) rotate(40deg);opacity:0}}
@keyframes pd-flash{40%{opacity:1;transform:scale(3)}100%{opacity:0;transform:scale(6)}}

.pd-reveal{max-width:620px;margin:0 auto}
.pd-award{padding:6px 0 40px}
.pd-award h2{font-size:48px;margin-top:6px}
.pd-award p{font-size:17px;line-height:1.6;color:#D8D4E8;max-width:480px;margin:14px auto 18px}
.pd-trophy-wrap{position:relative;width:230px;margin:0 auto 22px;animation:pd-rise 1s cubic-bezier(.2,.9,.25,1.15) both}
.pd-trophy{position:relative;display:block;width:100%;border-radius:14px;box-shadow:0 0 40px rgba(255,45,120,.55),0 0 90px rgba(0,245,228,.18)}
.pd-rays{position:absolute;left:50%;top:45%;width:560px;height:560px;margin:-280px 0 0 -280px;background:repeating-conic-gradient(rgba(255,45,120,.16) 0 10deg,transparent 10deg 20deg);border-radius:50%;-webkit-mask:radial-gradient(circle,#000 20%,transparent 68%);mask:radial-gradient(circle,#000 20%,transparent 68%);animation:pd-spin 18s linear infinite;pointer-events:none}
@keyframes pd-rise{from{opacity:0;transform:translateY(120px) scale(.6)}to{opacity:1;transform:none}}
@keyframes pd-spin{to{transform:rotate(360deg)}}
.pd-in{opacity:0;animation:pd-in .6s ease-out forwards}
.pd-d1{animation-delay:.7s}.pd-d2{animation-delay:.95s}.pd-d3{animation-delay:1.2s}.pd-d4{animation-delay:1.5s}.pd-d5{animation-delay:1.75s}.pd-d6{animation-delay:2.2s}
@keyframes pd-in{from{opacity:0;transform:translateY(14px)}to{opacity:1;transform:none}}
.pd-pill{display:inline-block;font-family:'DM Mono',monospace;font-size:12px;letter-spacing:1px;color:#00F5E4;border:1px solid rgba(0,245,228,.45);border-radius:999px;padding:7px 14px}
.pd-btn{font-family:'Bebas Neue',Impact,sans-serif;font-size:24px;letter-spacing:1.5px;color:#0D0A0E;background:#FF2D78;border:0;border-radius:999px;padding:12px 28px;cursor:pointer;box-shadow:0 0 24px rgba(255,45,120,.6)}
.pd-btn:hover{background:#ff4a8c}
.pd-row{display:flex;gap:10px;justify-content:center;flex-wrap:wrap}
.pd-btn-ghost{background:transparent;color:#00F5E4;border:1px solid rgba(0,245,228,.55);box-shadow:none}
.pd-btn-ghost:hover{background:rgba(0,245,228,.1)}
.pd-certs{display:flex;flex-direction:column;align-items:center;gap:16px;padding-bottom:20px}
.pd-cert{display:flex;flex-direction:column;align-items:center;gap:12px;width:100%}
.pd-cert img{width:100%;border-radius:10px;box-shadow:0 0 30px rgba(255,45,120,.35)}
.pd-sign{font-size:28px}
.pd-foot{margin-top:30px;font-family:'DM Mono',monospace;font-size:11px;letter-spacing:2px;text-transform:uppercase;color:#6f6884}
@media (prefers-reduced-motion:reduce){.pd *,.pd{animation:none!important}.pd-in{opacity:1}}
`

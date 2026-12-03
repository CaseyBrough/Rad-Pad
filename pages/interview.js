import { useState, useEffect } from 'react'
import { useRouter } from 'next/router'
import Head from 'next/head'
import { supabase } from '../lib/supabase'
import { formatLocal } from '../lib/interview'

// Public page (not behind the member sign-in): an applicant picks one of the
// interview times sent in their "Next steps" email. ?t=<token>[&slot=<ISO>]
// The token is the only key; the page shows nothing else about the application.

export default function Interview() {
  const router = useRouter()
  const [state, setState] = useState('loading') // loading | missing | pick | booked
  const [info, setInfo] = useState(null)
  const [choice, setChoice] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const token = typeof router.query.t === 'string' ? router.query.t : ''

  async function load(t, preferred) {
    const { data, error } = await supabase.rpc('interview_get', { p_token: t })
    if (error || !data) { setState('missing'); return }
    setInfo(data)
    if (data.booked_at) { setState('booked'); return }
    const want = preferred ? new Date(preferred).getTime() : NaN
    const hit = (data.slots || []).find(s => new Date(s).getTime() === want)
    setChoice(hit || '')
    setState('pick')
  }

  useEffect(() => {
    if (!router.isReady) return
    if (!token) { setState('missing'); return }
    load(token, typeof router.query.slot === 'string' ? router.query.slot : '')
  }, [router.isReady, token]) // eslint-disable-line react-hooks/exhaustive-deps

  async function book() {
    if (!choice) return
    setBusy(true); setError('')
    try {
      const r = await fetch('/api/interview-book', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ t: token, slot: choice }) })
      const j = await r.json().catch(() => ({}))
      if (r.ok) { setInfo(i => ({ ...i, booked_at: j.booked_at, zoom_url: j.zoom_url, zoom_password: j.zoom_password })); setState('booked'); window.scrollTo({ top: 0 }); return }
      if (j.error === 'slot-taken' || j.error === 'too-late' || j.error === 'not-offered') {
        setError('That time was just taken or is too close. Please pick another.')
        await load(token)
      } else if (j.error === 'already-booked') {
        await load(token)
      } else if (r.status === 429) {
        setError('Too many tries. Please wait a bit and try again.')
      } else {
        setError('Something went wrong. Please try again, or reply to the email.')
      }
    } catch {
      setError('We couldn’t reach the server. Check your connection and try again.')
    }
    setBusy(false)
  }

  const zone = typeof Intl !== 'undefined' ? Intl.DateTimeFormat().resolvedOptions().timeZone : ''
  const first = info?.first_name ? String(info.first_name).trim() : ''

  return (
    <div className="wrap">
      <Head>
        <title>Pick a time · The Rad Pad</title>
        <meta name="robots" content="noindex" />
      </Head>
      <div className="brand">
        <div className="logo">The Rad Pad</div>
        <div className="tag">New Member Intake</div>
      </div>
      <div className="card iv">
        {state === 'loading' && <p className="lede" style={{ marginTop: 30 }}>Loading…</p>}

        {state === 'missing' && (
          <div className="done">
            <h1>Link not found</h1>
            <p>This booking link isn’t valid anymore. Reply to the email you got from us and we’ll sort out a time.</p>
          </div>
        )}

        {state === 'booked' && info && (() => {
          const w = formatLocal(info.booked_at)
          return (
            <div className="done">
              <div className="check">✓</div>
              <h1>You’re booked</h1>
              <p><b>{w.day}</b> at <b>{w.time}</b> · {info.duration_min} min</p>
              {info.zoom_url
                ? <p style={{ marginTop: 14 }}><a href={info.zoom_url} target="_blank" rel="noopener noreferrer">Join the Zoom meeting</a>{info.zoom_password ? <> · passcode <b>{info.zoom_password}</b></> : null}</p>
                : <p style={{ marginTop: 14 }}>We’ll email you the Zoom link before the call.</p>}
              <p style={{ marginTop: 14 }}>A confirmation with a calendar invite is on its way to your inbox. Need to change it? Reply to that email.</p>
            </div>
          )
        })()}

        {state === 'pick' && info && (
          <>
            <h1 style={{ marginTop: 30 }}>{first ? `Pick a time, ${first}` : 'Pick a time'}</h1>
            <p className="lede">A {info.duration_min}-minute Zoom call. Times are shown in your time zone{zone ? ` (${zone.replace(/_/g, ' ')})` : ''}.</p>
            {info.slots.length === 0 ? (
              <div className="err">All of these times have passed or been taken. Reply to the email you got from us and we’ll find another.</div>
            ) : (
              <div className="slots" role="radiogroup" aria-label="Interview times">
                {info.slots.map(s => {
                  const w = formatLocal(s)
                  const on = choice === s
                  return (
                    <button key={s} type="button" role="radio" aria-checked={on} className={`slot${on ? ' on' : ''}`} onClick={() => setChoice(s)}>
                      <span className="d">{w.day}</span><span className="t">{w.time}</span>
                    </button>
                  )
                })}
              </div>
            )}
            {error && <div className="err" role="alert">{error}</div>}
            {info.slots.length > 0 && (
              <button className="submit-btn" type="button" disabled={!choice || busy} onClick={book}>{busy ? 'Booking…' : 'Book this time'}</button>
            )}
            <p className="lede" style={{ marginTop: 18, marginBottom: 0 }}>None of these work? Reply to the email and we’ll find another time.</p>
          </>
        )}
      </div>
      <style jsx global>{`
        .wrap { min-height: 100vh; background: var(--bg); padding: 40px 16px 64px; position: relative; isolation: isolate; overflow: hidden; }
        .wrap::before { content: ""; position: absolute; left: 50%; top: 42%; width: 980px; height: 980px; transform: translate(-50%, -50%); background: radial-gradient(circle, rgba(255,45,120,0.42) 0%, rgba(255,45,120,0.16) 38%, rgba(255,45,120,0) 68%); filter: blur(10px); pointer-events: none; z-index: -1; }
        .wrap .brand { text-align: center; margin-bottom: 28px; position: relative; }
        .wrap .logo { font-family: var(--font-display); font-size: 48px; color: var(--pink); text-shadow: 0 0 44px rgba(255,45,120,0.8); margin-bottom: 6px; }
        .wrap .tag { font-family: var(--font-mono); font-size: 11px; letter-spacing: 0.2em; text-transform: uppercase; color: var(--muted); }
        .wrap .card { position: relative; max-width: 560px; margin: 0 auto; background: var(--card); border: 1px solid var(--border); border-radius: 16px; padding: 0 30px 34px; overflow: hidden; box-shadow: 0 0 60px rgba(255,45,120,0.22); }
        .wrap h1 { font-family: var(--font-head); font-weight: 400; font-size: 34px; letter-spacing: 0.04em; margin: 0 0 8px; }
        .wrap .lede { color: var(--muted); font-size: 14px; line-height: 1.6; margin: 0 0 22px; }
        .wrap .slots { display: grid; gap: 10px; margin: 0 0 22px; }
        .wrap .slot { display: flex; justify-content: space-between; align-items: center; gap: 12px; width: 100%; padding: 14px 18px; border-radius: 12px; border: 1px solid rgba(240,235,248,0.18); background: transparent; color: var(--text); font: inherit; font-size: 15px; cursor: pointer; text-align: left; transition: border-color .15s, background .15s, color .15s; }
        .wrap .slot:hover { border-color: var(--border-hover-cyan); }
        .wrap .slot.on { border-color: var(--cyan); background: rgba(0,245,228,0.08); }
        .wrap .slot .t { font-family: var(--font-mono); font-size: 13px; color: var(--muted); white-space: nowrap; }
        .wrap .slot.on .t { color: var(--cyan); }
        .wrap .slot:focus-visible { outline: 2px solid var(--cyan); outline-offset: 2px; }
        .wrap .err { margin: 0 0 14px; padding: 10px 12px; border-radius: 8px; background: rgba(255,45,120,0.08); border: 1px solid rgba(255,45,120,0.3); font-size: 13px; color: var(--text); }
        .wrap .done { text-align: center; padding: 30px 0 0; }
        .wrap .done p { color: var(--muted); font-size: 15px; line-height: 1.65; max-width: 440px; margin: 0 auto; }
        .wrap .done b { color: var(--text); font-weight: 500; }
        .wrap .done a { color: var(--cyan); word-break: break-all; }
        .wrap .check { width: 56px; height: 56px; margin: 0 auto 16px; border-radius: 50%; border: 1px solid var(--cyan); color: var(--cyan); display: flex; align-items: center; justify-content: center; font-size: 26px; box-shadow: 0 0 30px rgba(0,245,228,0.3); }
        @media (max-width: 560px) { .wrap .card { padding: 0 18px 26px; } .wrap .logo { font-size: 40px; } }
      `}</style>
    </div>
  )
}

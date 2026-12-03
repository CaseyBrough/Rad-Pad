import { useState, useEffect, useCallback } from 'react'
import { adminDb as supabase } from './adminDb'
import { useAdmin } from './AdminContext'
import { defaultNextStepsMessage, formatEastern, interviewUrl } from '../../lib/interview'

// Inside an application's slide-over panel:
//   Activity   every email sent to this applicant and whether they booked
//   Next steps write a message, offer interview times, preview, send
// The applicant books on /interview; both sides then get a calendar invite.

const ZOOM_STORE = 'radpad:interviewZoom'
const DURATIONS = [15, 20, 30, 45, 60]

const KIND = {
  email_received: 'Email: “We got your application”',
  email_next_steps: 'Email: next steps + interview times',
  booked: 'Booked an interview',
  zoom_meeting: 'Zoom meeting',
  email_booking_confirmation: 'Email: booking confirmation to them',
  email_booking_alert: 'Email: booking alert to the team',
}
const when = iso => new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })

// A datetime-local value for the i-th weekday from 2 days out, at 2pm local time.
function suggest(i) {
  const d = new Date()
  d.setDate(d.getDate() + 2)
  let left = i
  for (;;) {
    if (d.getDay() !== 0 && d.getDay() !== 6) { if (left === 0) break; left-- }
    d.setDate(d.getDate() + 1)
  }
  d.setHours(14, 0, 0, 0)
  const pad = n => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

export default function IntakeNextSteps({ row, adminKey, onChanged }) {
  const { toast } = useAdmin()
  const [hist, setHist] = useState(null)
  const [open, setOpen] = useState(false)
  const [duration, setDuration] = useState(30)
  const [message, setMessage] = useState(() => defaultNextStepsMessage(row, 30))
  const [edited, setEdited] = useState(false)
  const [slots, setSlots] = useState(() => [suggest(0), suggest(1), suggest(2)])
  const [zoom, setZoom] = useState(() => { try { return localStorage.getItem(ZOOM_STORE) || '' } catch { return '' } })
  const [preview, setPreview] = useState('')
  const [busy, setBusy] = useState('')
  const [zoomAuto, setZoomAuto] = useState(false)

  const loadHist = useCallback(async () => {
    const { data, error } = await supabase.rpc('admin_intake_history', { k: adminKey, row_id: row.id })
    if (!error) setHist(data || { events: [], interview: null })
    else setHist({ events: [], interview: null, error: error.message })
  }, [adminKey, row.id])

  useEffect(() => { loadHist() }, [loadHist])
  useEffect(() => {
    fetch('/api/intake-next-steps').then(r => r.json()).then(j => setZoomAuto(!!j.zoom)).catch(() => {})
  }, [])
  useEffect(() => { if (!edited) setMessage(defaultNextStepsMessage(row, duration)) }, [duration, edited, row])

  const iv = hist?.interview
  const booked = iv?.booked_at
  const isoSlots = slots.filter(Boolean).map(s => new Date(s)).filter(d => !isNaN(d)).map(d => d.toISOString())

  async function call(previewOnly) {
    setBusy(previewOnly ? 'preview' : 'send')
    try { localStorage.setItem(ZOOM_STORE, zoom.trim()) } catch {}
    const r = await fetch('/api/intake-next-steps', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ k: adminKey, id: row.id, message, slots: isoSlots, duration, zoom, preview: previewOnly }),
    })
    const j = await r.json().catch(() => ({}))
    setBusy('')
    if (!r.ok) {
      const msg = j.message || (j.error === 'not-configured' ? 'Email isn’t set up on this deployment.' : j.error === 'already-booked' ? 'They already booked a time.' : j.error || r.status)
      toast(`Couldn’t ${previewOnly ? 'preview' : 'send'}: ${msg}`, { type: 'error', duration: 8000 })
      return
    }
    if (previewOnly) { setPreview(j.html); return }
    if (j.emailed) toast(`Next steps sent to ${row.first_name}`)
    else toast('Times saved, but the email didn’t go out. Copy the booking link below and send it yourself.', { type: 'error', duration: 10000 })
    setOpen(false); setPreview('')
    await loadHist()
    onChanged && onChanged()
  }

  function send() {
    if (!window.confirm(`Email ${row.first_name} at ${row.email} with ${isoSlots.length} interview time${isoSlots.length === 1 ? '' : 's'}?${iv && !booked ? ' This replaces the times you sent before.' : ''}`)) return
    call(false)
  }

  const copyLink = async () => {
    try { await navigator.clipboard.writeText(interviewUrl(iv.token)); toast('Booking link copied') } catch { toast('Couldn’t copy', { type: 'error' }) }
  }

  return (
    <>
      <div className="adm-card" style={{ marginTop: 0, marginBottom: 14 }}>
        <div className="adm-label">Activity</div>
        {!hist ? <p>Loading…</p> : (
          <>
            {hist.events.length === 0 && <p style={{ color: 'var(--muted)' }}>No emails logged yet. Logging started Dec 3, 2026, so earlier confirmation emails don’t show here.</p>}
            {hist.events.map((e, i) => (
              <p key={i} style={{ marginBottom: 6, fontSize: 14 }}>
                <span style={{ color: e.ok ? 'var(--cyan)' : 'var(--pink)' }}>{e.ok ? '✓' : '✕'}</span>{' '}
                {KIND[e.kind] || e.kind}{e.detail ? ` · ${e.detail}` : ''}{!e.ok ? ' (didn’t send)' : ''}
                <span style={{ color: 'var(--muted)' }}> · {when(e.at)}</span>
              </p>
            ))}
            {iv && (
              <div style={{ marginTop: 10, paddingTop: 10, borderTop: '1px solid var(--border)' }}>
                {booked ? (
                  <p style={{ fontSize: 14 }}><b style={{ color: 'var(--text)' }}>Interview:</b> {formatEastern(booked)} · {iv.duration_min} min{iv.zoom_url ? <> · <a href={iv.zoom_url} target="_blank" rel="noopener noreferrer">Zoom meeting</a></> : ' · no Zoom link yet, email them one'}</p>
                ) : (
                  <p style={{ fontSize: 14 }}><b style={{ color: 'var(--text)' }}>Waiting for them to book</b> · {iv.slots.length} time{iv.slots.length === 1 ? '' : 's'} offered{' '}
                    <button type="button" className="adm-btn sm" style={{ marginLeft: 6 }} onClick={copyLink}>Copy booking link</button></p>
                )}
              </div>
            )}
          </>
        )}
      </div>

      {row.status !== 'approved' && !booked && (
        <div className="adm-card" style={{ marginTop: 0, marginBottom: 14 }}>
          <h2>Next steps: interview</h2>
          {!open ? (
            <>
              <p>Email them a message with interview times. They pick one on a booking page, and you both get a calendar invite.</p>
              <button type="button" className="adm-btn cyan" style={{ marginTop: 12 }} onClick={() => setOpen(true)}>{iv ? 'Send new times' : 'Write next steps email'}</button>
            </>
          ) : (
            <>
              <div className="form-group" style={{ marginTop: 12 }}>
                <label className="form-label" htmlFor="ns-msg">Message</label>
                <textarea id="ns-msg" className="form-textarea" rows={10} value={message} onChange={e => { setMessage(e.target.value); setEdited(true) }} />
                {edited && <button type="button" className="adm-btn sm" style={{ marginTop: 6, alignSelf: 'flex-start' }} onClick={() => setEdited(false)}>Reset to default text</button>}
              </div>

              <div className="form-group" style={{ marginTop: 12 }}>
                <span className="form-label">Times you’re free (your time zone)</span>
                {slots.map((s, i) => (
                  <div key={i} style={{ display: 'flex', gap: 8, marginBottom: 6 }}>
                    <input className="form-input" type="datetime-local" aria-label={`Time ${i + 1}`} value={s} step={900}
                      onChange={e => setSlots(list => list.map((x, j) => (j === i ? e.target.value : x)))} />
                    <button type="button" className="adm-btn sm" aria-label={`Remove time ${i + 1}`} disabled={slots.length === 1}
                      onClick={() => setSlots(list => list.filter((_, j) => j !== i))}>✕</button>
                  </div>
                ))}
                {slots.length < 8 && <button type="button" className="adm-btn sm" style={{ alignSelf: 'flex-start' }} onClick={() => setSlots(list => [...list, suggest(list.length)])}>+ Add a time</button>}
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '120px 1fr', gap: 10, marginTop: 12 }}>
                <div className="form-group">
                  <label className="form-label" htmlFor="ns-dur">Length</label>
                  <select id="ns-dur" className="form-select" value={duration} onChange={e => setDuration(Number(e.target.value))}>
                    {DURATIONS.map(d => <option key={d} value={d}>{d} min</option>)}
                  </select>
                </div>
                {zoomAuto ? (
                  <div className="form-group">
                    <span className="form-label">Zoom</span>
                    <p style={{ fontSize: 13, color: 'var(--cyan)', margin: '10px 0 0' }}>Connected. Each booking gets its own private meeting with a passcode and waiting room.</p>
                  </div>
                ) : (
                  <div className="form-group">
                    <label className="form-label" htmlFor="ns-zoom">Zoom link for interviews</label>
                    <input id="ns-zoom" className="form-input" type="url" placeholder="https://zoom.us/j/…" value={zoom} onChange={e => setZoom(e.target.value)} />
                  </div>
                )}
              </div>
              {!zoomAuto && <p style={{ fontSize: 13, color: 'var(--muted)', marginTop: 6 }}>Zoom isn’t connected, so this link is used for every booking. It’s only shown to them after they book. Leave it empty to send a link yourself.</p>}

              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 14 }}>
                <button type="button" className="adm-btn" disabled={!!busy || !isoSlots.length} onClick={() => call(true)}>{busy === 'preview' ? 'Loading…' : 'Preview email'}</button>
                <button type="button" className="adm-btn primary" disabled={!!busy || !isoSlots.length || !message.trim()} onClick={send}>{busy === 'send' ? 'Sending…' : 'Send to ' + (row.first_name || 'them')}</button>
                <button type="button" className="adm-btn" onClick={() => { setOpen(false); setPreview('') }}>Close</button>
              </div>
              {preview && (
                <iframe title="Email preview" sandbox="" srcDoc={preview} style={{ width: '100%', height: 640, marginTop: 14, border: '1px solid var(--border)', borderRadius: 10, background: '#0D0A0E' }} />
              )}
            </>
          )}
        </div>
      )}
    </>
  )
}

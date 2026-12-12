import { useState, useEffect, useCallback } from 'react'
import { adminDb as supabase } from './adminDb'
import { useAdmin } from './AdminContext'
import { MERGE_FIELDS, TEMPLATE_LABELS, templateFor, usesBookingLink } from '../../lib/applicantTemplates'

// The two email composers for applicants, used on one application (its
// slide-over panel) or on several at once (tick them in the list):
//   InterviewComposer  your message + interview times they book on /interview
//   FollowUpComposer   any message, in the same branded email
// Both take merge fields ({first_name}, {business}, ...) and can save what you
// wrote as the default for next time (intake_email_templates).

const ZOOM_STORE = 'radpad:interviewZoom'
const DURATIONS = [15, 20, 30, 45, 60]
const noEnter = e => { if (e.key === 'Enter') e.preventDefault() } // the side panel submits on Enter

// A datetime-local value for the i-th weekday from 2 days out, at 2pm local time.
export function suggest(i) {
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

// Saved templates, shared by every composer on the page.
export function useTemplates(adminKey) {
  const [saved, setSaved] = useState(null)
  const load = useCallback(async () => {
    if (!adminKey) { setSaved(null); return }
    const { data, error } = await supabase.rpc('admin_intake_templates', { k: adminKey })
    setSaved(error ? {} : data || {})
  }, [adminKey])
  useEffect(() => { load() }, [load])
  const save = useCallback(async (key, subject, body) => {
    const { error } = await supabase.rpc('admin_intake_template_save', { k: adminKey, p_key: key, p_subject: subject, p_body: body })
    if (!error) await load()
    return error
  }, [adminKey, load])
  return { saved, save }
}

const who = rows => (rows.length === 1 ? rows[0].first_name || 'them' : `${rows.length} people`)

// Toast for a send to one or several applicants.
function report(toast, rows, j, what) {
  const results = Array.isArray(j.results) ? j.results : []
  const ok = results.filter(r => r.emailed)
  const bad = results.filter(r => !r.emailed)
  if (!bad.length) { toast(`${what} sent to ${ok.length === 1 ? ok[0].name : `${ok.length} people`}`); return }
  const why = r => (r.error === 'already-booked' ? 'already booked' : r.error ? r.error : 'email didn’t go out')
  toast(`${ok.length ? `Sent to ${ok.length}. ` : ''}Not sent: ${bad.map(r => `${r.name} (${why(r)})`).join(', ')}.${bad.some(r => !r.error) ? ' Their booking link is still saved; copy it from their application.' : ''}`, { type: 'error', duration: 12000 })
}

function errorText(j, status) {
  if (j.message) return j.message
  if (j.error === 'not-configured') return 'Email isn’t set up on this deployment.'
  if (j.error === 'bad-key') return 'Your passphrase didn’t work. Lock and unlock the tab.'
  return j.error || `error ${status}`
}

function MergeHint() {
  return (
    <p style={{ fontSize: 12, color: 'var(--muted)', marginTop: 6 }}>
      Fill-ins: {MERGE_FIELDS.map(([f, what], i) => <span key={f}>{i ? ' · ' : ''}<code title={what}>{f}</code></span>)}
    </p>
  )
}

// Subject + message fields with "save as default" / "back to default".
function Draft({ tplKey, tpl, subject, setSubject, body, setBody, onSave, onReset, idPrefix }) {
  const changed = subject.trim() !== tpl.subject.trim() || body.trim() !== tpl.body.trim()
  return (
    <>
      <div className="form-group" style={{ marginTop: 12 }}>
        <label className="form-label" htmlFor={`${idPrefix}-subj`}>Subject</label>
        <input id={`${idPrefix}-subj`} className="form-input" value={subject} maxLength={200} onKeyDown={noEnter} onChange={e => setSubject(e.target.value)} />
      </div>
      <div className="form-group" style={{ marginTop: 12 }}>
        <label className="form-label" htmlFor={`${idPrefix}-msg`}>Message</label>
        <textarea id={`${idPrefix}-msg`} className="form-textarea" rows={10} value={body} onChange={e => setBody(e.target.value)} />
        <MergeHint />
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 4 }}>
          {changed && <button type="button" className="adm-btn sm" onClick={onSave}>Save as my default {TEMPLATE_LABELS[tplKey].toLowerCase()} email</button>}
          {changed && <button type="button" className="adm-btn sm" onClick={() => { setSubject(tpl.subject); setBody(tpl.body) }}>Undo changes</button>}
          {!changed && tpl.saved && <button type="button" className="adm-btn sm" onClick={onReset}>Go back to the built-in text</button>}
        </div>
      </div>
    </>
  )
}

function useDraft(initialKey, templates, toast) {
  const [key, setKey] = useState(initialKey)
  const tpl = templateFor(key, templates.saved)
  const [subject, setSubject] = useState(tpl.subject)
  const [body, setBody] = useState(tpl.body)
  const [touched, setTouched] = useState(false)
  // Follow the chosen template (and its saved version once it loads), unless you've started typing.
  useEffect(() => { if (!touched) { setSubject(tpl.subject); setBody(tpl.body) } }, [tpl.subject, tpl.body, touched])
  const onSave = async () => {
    const err = await templates.save(key, subject, body)
    if (err) toast(`Couldn’t save: ${err.message}`, { type: 'error', duration: 7000 })
    else { toast('Saved. New emails start from this text.'); setTouched(false) }
  }
  const onReset = async () => {
    if (!window.confirm('Delete your saved version and go back to the built-in text?')) return
    const err = await templates.save(key, null, null)
    if (err) toast(`Couldn’t reset: ${err.message}`, { type: 'error', duration: 7000 })
    else setTouched(false)
  }
  return {
    tplKey: key, tpl, subject, body, onSave, onReset,
    setSubject: v => { setTouched(true); setSubject(v) },
    setBody: v => { setTouched(true); setBody(v) },
    choose: k => { setTouched(false); setKey(k) },
  }
}

function Preview({ preview }) {
  if (!preview) return null
  return (
    <>
      <p style={{ fontSize: 13, color: 'var(--muted)', marginTop: 14 }}>Preview for {preview.for} · Subject: <b style={{ color: 'var(--text)' }}>{preview.subject}</b></p>
      <iframe title="Email preview" sandbox="" srcDoc={preview.html} style={{ width: '100%', height: 640, marginTop: 8, border: '1px solid var(--border)', borderRadius: 10, background: '#0D0A0E' }} />
    </>
  )
}

// ── Interview times ─────────────────────────────────────────────────────────
export function InterviewComposer({ rows, adminKey, templates, replacing, onSent, onClose }) {
  const { toast } = useAdmin()
  const d = useDraft('next_steps', templates, toast)
  const [duration, setDuration] = useState(30)
  const [slots, setSlots] = useState(() => [suggest(0), suggest(1), suggest(2)])
  const [zoom, setZoom] = useState(() => { try { return localStorage.getItem(ZOOM_STORE) || '' } catch { return '' } })
  const [zoomAuto, setZoomAuto] = useState(false)
  const [preview, setPreview] = useState(null)
  const [busy, setBusy] = useState('')

  useEffect(() => {
    fetch('/api/intake-next-steps').then(r => r.json()).then(j => setZoomAuto(!!j.zoom)).catch(() => {})
  }, [])

  const isoSlots = slots.filter(Boolean).map(s => new Date(s)).filter(x => !isNaN(x)).map(x => x.toISOString())

  async function call(previewOnly) {
    setBusy(previewOnly ? 'preview' : 'send')
    try { localStorage.setItem(ZOOM_STORE, zoom.trim()) } catch {}
    const r = await fetch('/api/intake-next-steps', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ k: adminKey, ids: rows.map(x => x.id), subject: d.subject, message: d.body, slots: isoSlots, duration, zoom, preview: previewOnly }),
    })
    const j = await r.json().catch(() => ({}))
    setBusy('')
    if (!r.ok) { toast(`Couldn’t ${previewOnly ? 'preview' : 'send'}: ${errorText(j, r.status)}`, { type: 'error', duration: 8000 }); return }
    if (previewOnly) { setPreview(j); return }
    report(toast, rows, j, 'Interview times')
    setPreview(null)
    onSent && onSent(j)
  }

  function send() {
    const many = rows.length > 1
    const msg = many
      ? `Email ${rows.length} people the same ${isoSlots.length} interview time${isoSlots.length === 1 ? '' : 's'}? Each gets their own booking link, and a time disappears for everyone once someone books it.${replacing ? ' Anyone you already sent times to (and who hasn’t booked) gets these instead.' : ''}`
      : `Email ${rows[0].first_name} at ${rows[0].email} with ${isoSlots.length} interview time${isoSlots.length === 1 ? '' : 's'}?${replacing ? ' This replaces the times you sent before.' : ''}`
    if (window.confirm(msg)) call(false)
  }

  return (
    <>
      <Draft idPrefix={`ns-${rows.length}`} {...d} />

      <div className="form-group" style={{ marginTop: 12 }}>
        <span className="form-label">Times you’re free (your time zone)</span>
        {slots.map((s, i) => (
          <div key={i} style={{ display: 'flex', gap: 8, marginBottom: 6 }}>
            <input className="form-input" type="datetime-local" aria-label={`Time ${i + 1}`} value={s} step={900} onKeyDown={noEnter}
              onChange={e => setSlots(list => list.map((x, j) => (j === i ? e.target.value : x)))} />
            <button type="button" className="adm-btn sm" aria-label={`Remove time ${i + 1}`} disabled={slots.length === 1}
              onClick={() => setSlots(list => list.filter((_, j) => j !== i))}>✕</button>
          </div>
        ))}
        {slots.length < 8 && <button type="button" className="adm-btn sm" style={{ alignSelf: 'flex-start' }} onClick={() => setSlots(list => [...list, suggest(list.length)])}>+ Add a time</button>}
        {rows.length > 1 && <p style={{ fontSize: 12, color: 'var(--muted)', marginTop: 6 }}>Offer at least as many times as people. Once one person books a time, it drops off everyone else’s booking page.</p>}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '120px 1fr', gap: 10, marginTop: 12 }}>
        <div className="form-group">
          <label className="form-label" htmlFor={`ns-dur-${rows.length}`}>Length</label>
          <select id={`ns-dur-${rows.length}`} className="form-select" value={duration} onChange={e => setDuration(Number(e.target.value))}>
            {DURATIONS.map(x => <option key={x} value={x}>{x} min</option>)}
          </select>
        </div>
        {zoomAuto ? (
          <div className="form-group">
            <span className="form-label">Zoom</span>
            <p style={{ fontSize: 13, color: 'var(--cyan)', margin: '10px 0 0' }}>Connected. Each booking gets its own private meeting with a passcode and waiting room.</p>
          </div>
        ) : (
          <div className="form-group">
            <label className="form-label" htmlFor={`ns-zoom-${rows.length}`}>Zoom link for interviews</label>
            <input id={`ns-zoom-${rows.length}`} className="form-input" type="url" placeholder="https://zoom.us/j/…" value={zoom} onKeyDown={noEnter} onChange={e => setZoom(e.target.value)} />
          </div>
        )}
      </div>
      {!zoomAuto && <p style={{ fontSize: 13, color: 'var(--muted)', marginTop: 6 }}>Zoom isn’t connected, so this link is used for every booking. It’s only shown to them after they book. Leave it empty to send a link yourself.</p>}

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 14 }}>
        <button type="button" className="adm-btn" disabled={!!busy || !isoSlots.length} onClick={() => call(true)}>{busy === 'preview' ? 'Loading…' : 'Preview email'}</button>
        <button type="button" className="adm-btn primary" disabled={!!busy || !isoSlots.length || !d.body.trim()} onClick={send}>{busy === 'send' ? 'Sending…' : `Send to ${who(rows)}`}</button>
        {onClose && <button type="button" className="adm-btn" onClick={onClose}>Close</button>}
      </div>
      <Preview preview={preview} />
    </>
  )
}

// ── Follow-up ───────────────────────────────────────────────────────────────
// canBook(row): true when that applicant has times and hasn't booked, so {booking_link} works.
export function FollowUpComposer({ rows, adminKey, templates, startWith = 'follow_up', canBook, onSent, onClose }) {
  const { toast } = useAdmin()
  const d = useDraft(startWith, templates, toast)
  const [preview, setPreview] = useState(null)
  const [busy, setBusy] = useState('')

  const needsLink = usesBookingLink(d.body) || usesBookingLink(d.subject)
  const noLink = needsLink && canBook ? rows.filter(r => !canBook(r)) : []

  function pick(key) { d.choose(key); setPreview(null) }

  async function call(previewOnly) {
    setBusy(previewOnly ? 'preview' : 'send')
    const r = await fetch('/api/intake-email', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ k: adminKey, ids: rows.map(x => x.id), subject: d.subject, message: d.body, preview: previewOnly }),
    })
    const j = await r.json().catch(() => ({}))
    setBusy('')
    if (!r.ok) { toast(`Couldn’t ${previewOnly ? 'preview' : 'send'}: ${errorText(j, r.status)}`, { type: 'error', duration: 9000 }); return }
    if (previewOnly) { setPreview(j); return }
    report(toast, rows, j, 'Email')
    setPreview(null)
    onSent && onSent(j)
  }

  function send() {
    const msg = rows.length > 1 ? `Email ${rows.length} people “${d.subject.trim()}”? Each gets their own copy with their name filled in.` : `Email ${rows[0].first_name} at ${rows[0].email}: “${d.subject.trim()}”?`
    if (window.confirm(msg)) call(false)
  }

  return (
    <>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
        {['follow_up', 'reminder'].map(key => (
          <button key={key} type="button" className={`adm-btn sm${d.tplKey === key ? ' cyan' : ''}`} onClick={() => pick(key)}>{TEMPLATE_LABELS[key]}</button>
        ))}
      </div>
      <Draft idPrefix={`fu-${rows.length}`} {...d} />
      {noLink.length > 0 && (
        <p style={{ fontSize: 13, color: 'var(--pink)', marginTop: 8 }}>
          {'{booking_link}'} only works for people you’ve sent times who haven’t booked. Not for: {noLink.map(r => r.first_name || r.email).join(', ')}. Take it out, or send {noLink.length === 1 ? 'them' : 'those people'} times first.
        </p>
      )}
      {needsLink && <p style={{ fontSize: 12, color: 'var(--muted)', marginTop: 6 }}>Because this uses {'{booking_link}'}, the email also gets a Pick a time button.</p>}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 14 }}>
        <button type="button" className="adm-btn" disabled={!!busy || !d.body.trim() || !d.subject.trim()} onClick={() => call(true)}>{busy === 'preview' ? 'Loading…' : 'Preview email'}</button>
        <button type="button" className="adm-btn primary" disabled={!!busy || !d.body.trim() || !d.subject.trim() || noLink.length > 0} onClick={send}>{busy === 'send' ? 'Sending…' : `Send to ${who(rows)}`}</button>
        {onClose && <button type="button" className="adm-btn" onClick={onClose}>Close</button>}
      </div>
      <Preview preview={preview} />
    </>
  )
}

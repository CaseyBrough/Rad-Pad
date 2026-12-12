import { useState, useEffect, useCallback } from 'react'
import { getAdminKey } from './adminDb'
import { useAdmin } from './AdminContext'
import { PageHeader } from './ui'

const post = async body => {
  const r = await fetch('/api/digest', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ k: getAdminKey(), ...body }) })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(j.error === 'not-configured' ? 'Email sending isn’t set up on this deployment.' : j.detail || j.error || `error ${r.status}`)
  return j
}

const CYCLES = [
  { days: 7, label: 'Every week' },
  { days: 14, label: 'Every 2 weeks' },
  { days: 21, label: 'Every 3 weeks' },
  { days: 28, label: 'Every 4 weeks' },
]

// 'YYYY-MM-DD' → 'Mon, Dec 15'
const prettyDate = key => {
  if (!key) return ''
  const [y, m, d] = key.split('-').map(Number)
  return new Date(y, m - 1, d).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
}
const daysBetween = (from, to) => {
  const ms = k => { const [y, m, d] = k.split('-').map(Number); return Date.UTC(y, m - 1, d) }
  return Math.round((ms(to) - ms(from)) / 864e5)
}
const inDays = n => (n <= 0 ? 'today' : n === 1 ? 'tomorrow' : `in ${n} days`)

export default function DigestSection() {
  const { counts, toast } = useAdmin()
  const [state, setState] = useState(null)
  const [intro, setIntro] = useState('')
  const [preview, setPreview] = useState(null)
  const [loading, setLoading] = useState(true)
  const [testTo, setTestTo] = useState('hello@theradpad.org')
  const [busy, setBusy] = useState(null)
  const [confirming, setConfirming] = useState(false)

  const refresh = useCallback(async text => {
    setLoading(true)
    try { setPreview(await post({ action: 'preview', intro: text })) } catch (e) { toast(`Couldn’t build the preview: ${e.message}`, { type: 'error', duration: 7000 }) }
    setLoading(false)
  }, [toast])

  useEffect(() => {
    post({ action: 'state' }).then(s => { setState(s); setIntro(s?.intro || ''); refresh(s?.intro || '') }, e => {
      toast(`Couldn’t load the schedule: ${e.message}`, { type: 'error', duration: 7000 })
      refresh('')
    })
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  async function save(changes, done) {
    setBusy('save')
    try { setState(await post({ action: 'save', intro, ...changes })); if (done) toast(done) } catch (e) { toast(`Couldn’t save: ${e.message}`, { type: 'error', duration: 7000 }) }
    setBusy(null)
  }
  async function skip() {
    setBusy('skip')
    try { const s = await post({ action: 'skip' }); setState(s); toast(`Skipped. Next one goes out ${prettyDate(s.next_date)}.`) } catch (e) { toast(`Couldn’t skip: ${e.message}`, { type: 'error', duration: 7000 }) }
    setBusy(null)
  }
  async function sendTest() {
    setBusy('test')
    try { await post({ action: 'test', intro, to: testTo }); toast(`Test sent to ${testTo}`) } catch (e) { toast(e.message, { type: 'error', duration: 7000 }) }
    setBusy(null)
  }
  async function sendNow() {
    setBusy('send')
    try {
      const j = await post({ action: 'send', intro })
      toast(j.queued > 0 ? `Sent to ${j.sent} today. The other ${j.queued} go out at 7 AM ET.` : `Sent to ${j.sent} members`, { duration: 7000 })
      setConfirming(false)
      setState(await post({ action: 'state' }))
      setIntro('')
    } catch (e) { toast(e.message, { type: 'error', duration: 9000 }) }
    setBusy(null)
  }

  const s = preview?.stats
  const cycle = state?.every_days || 14
  const until = state?.next_date && state?.today ? daysBetween(state.today, state.next_date) : null
  const lastAgo = state?.last_sent ? Math.floor((Date.now() - new Date(state.last_sent).getTime()) / 864e5) : null
  const noteDirty = (state?.intro || '') !== intro

  return (
    <>
      <PageHeader title="Member Email" sub="The regular roundup: upcoming calls, new recordings, new members and perks. It builds itself from the hub and sends itself on schedule. Add a note at the top if you want." />

      <div className="adm-digest">
        <div className="adm-digest-side">
          <div className={`adm-card${state?.enabled ? ' ok' : ''}`}>
            {!state ? <p>Loading the schedule…</p> : (
              <>
                <div className="adm-weekly-head">
                  <div>
                    <h2>{state.enabled ? 'On autopilot' : 'Paused'}</h2>
                    <p>{state.enabled
                      ? <>Next one goes out <b>{prettyDate(state.next_date)}</b> ({inDays(until)}) at 7 AM ET.</>
                      : 'Nothing goes out by itself. You can still send one by hand below.'}</p>
                  </div>
                  <button className={`adm-btn sm${state.enabled ? '' : ' primary'}`} disabled={!!busy} onClick={() => save({ enabled: !state.enabled }, state.enabled ? 'Member email paused' : 'Member email is back on autopilot')}>{state.enabled ? 'Pause' : 'Turn on'}</button>
                </div>
                <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
                  <select className="form-select" style={{ flex: '1 1 140px' }} aria-label="How often" value={cycle} disabled={!!busy} onChange={e => save({ every_days: Number(e.target.value) }, 'Schedule saved')}>
                    {CYCLES.map(c => <option key={c.days} value={c.days}>{c.label}</option>)}
                  </select>
                  <input className="form-input" style={{ flex: '1 1 140px' }} type="date" aria-label="Next send date" value={state.next_date || ''} min={state.today} disabled={!!busy} onChange={e => e.target.value && save({ next_date: e.target.value }, `Next one moved to ${prettyDate(e.target.value)}`)} />
                </div>
                {state.enabled && <button className="adm-btn sm" style={{ marginTop: 10 }} onClick={skip} disabled={!!busy}>{busy === 'skip' ? 'Skipping…' : `Skip this one (next would be ${prettyDate(addDays(state.next_date > state.today ? state.next_date : state.today, cycle))})`}</button>}
                <p className="adm-notes-sub" style={{ marginTop: 10 }}>
                  Last sent: {state.last_sent ? `${new Date(state.last_sent).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })} (${lastAgo === 0 ? 'today' : `${lastAgo} day${lastAgo === 1 ? '' : 's'} ago`})` : 'not yet on autopilot'}.
                  {' '}If nothing is coming up and nothing is new, that round is skipped instead of sending an empty email.
                </p>
              </>
            )}
          </div>

          {s && (
            <div className={`adm-card${preview.quiet ? ' alert' : ''}`} style={{ marginTop: 12 }}>
              <div className="form-label">In this one</div>
              <p style={{ marginTop: 4 }}>{s.calls} call{s.calls === 1 ? '' : 's'} coming up, {s.recordings} new recording{s.recordings === 1 ? '' : 's'}, {s.newMembers} new member{s.newMembers === 1 ? '' : 's'}, {s.perks} perk{s.perks === 1 ? '' : 's'}{s.topics ? `, ${s.topics} topic${s.topics === 1 ? '' : 's'}` : ''}.</p>
              {preview.quiet && <p style={{ marginTop: 6 }}>Nothing new right now, so the next automatic round would be skipped.</p>}
            </div>
          )}

          <div className="adm-card" style={{ marginTop: 12 }}>
            <label className="form-label" htmlFor="dg-intro">Your note at the top <span className="adm-opt">(optional, used once)</span></label>
            <textarea id="dg-intro" className="form-textarea" style={{ minHeight: 110, marginTop: 6 }} value={intro} onChange={e => setIntro(e.target.value)} placeholder="A line or two from you. Leave empty to skip." />
            <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
              <button className="adm-btn sm primary" onClick={() => save({}, 'Note saved for the next email')} disabled={!!busy || !noteDirty}>{busy === 'save' ? 'Saving…' : 'Save note'}</button>
              <button className="adm-btn sm" onClick={() => refresh(intro)} disabled={loading}>{loading ? 'Building…' : 'Update preview'}</button>
            </div>
          </div>

          <div className="adm-card" style={{ marginTop: 12 }}>
            <label className="form-label" htmlFor="dg-test">Send a test to</label>
            <input id="dg-test" className="form-input" style={{ marginTop: 6 }} value={testTo} onChange={e => setTestTo(e.target.value)} />
            <button className="adm-btn sm" style={{ marginTop: 10 }} onClick={sendTest} disabled={!!busy}>{busy === 'test' ? 'Sending…' : 'Send test'}</button>
          </div>

          <div className="adm-card alert" style={{ marginTop: 12 }}>
            {!confirming ? (
              <button className="adm-btn" style={{ width: '100%' }} onClick={() => setConfirming(true)} disabled={!preview || !!busy}>Send it now instead</button>
            ) : (
              <>
                <p style={{ color: 'var(--text)' }}>This emails {counts?.access || 'every'} members from hello@theradpad.org: up to 55 today, the rest at 7 AM ET the next day. It counts as this round, so the next automatic one moves a cycle later. It can’t be unsent.</p>
                <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
                  <button className="adm-btn primary" onClick={sendNow} disabled={!!busy}>{busy === 'send' ? 'Sending…' : 'Yes, send it'}</button>
                  <button className="adm-btn" onClick={() => setConfirming(false)} disabled={!!busy}>Cancel</button>
                </div>
              </>
            )}
          </div>
        </div>
        <div className="adm-digest-preview">
          {preview && <div className="adm-mail-subject">{preview.subject}</div>}
          {preview ? <iframe title="Member email preview" srcDoc={preview.html} sandbox="" /> : <div className="adm-loading">Building the preview…</div>}
        </div>
      </div>
    </>
  )
}

function addDays(key, n) {
  const [y, m, d] = key.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10)
}

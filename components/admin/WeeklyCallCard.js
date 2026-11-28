import { useState, useEffect } from 'react'
import { adminDb as supabase, getAdminKey } from './adminDb'

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const BLANK = { on: false, weekday: 2, weeks: 4, title: 'Weekly group call', type: 'Community Call', platform: 'Zoom', time: '', duration: '', zoom_url: '', description: '' }
const fmt = ds => new Date(`${ds}T12:00:00`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })

// The weekly call makes itself: every day the cron (and "Make them now") adds
// the next few weeks' calls on the chosen day. A date that already has any
// event (including a "No call" note) is skipped, and a date is only ever made
// once, so a call you delete stays deleted.
export default function WeeklyCallCard({ onMade, toast }) {
  const [tpl, setTpl] = useState(null)
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    supabase.from('site_settings').select('key,value').then(({ data }) => {
      const s = Object.fromEntries((data || []).map(r => [r.key, r.value]))
      let saved = null
      try { saved = s.call_template ? JSON.parse(s.call_template) : null } catch { saved = null }
      setTpl({ ...BLANK, time: s.default_call_time || '', duration: s.default_call_duration || '', zoom_url: s.standing_zoom_url || '', ...(saved || {}) })
      if (!saved) setOpen(true)
    })
  }, [])

  if (!tpl) return null
  const set = (k, v) => setTpl(t => ({ ...t, [k]: v }))

  async function save(next = tpl, makeNow = false) {
    setBusy(true)
    const { error } = await supabase.from('site_settings').upsert([{ key: 'call_template', value: JSON.stringify(next) }])
    if (error) { setBusy(false); toast(`Couldn't save: ${error.message}`, { type: 'error', duration: 6000 }); return }
    setTpl(next)
    if (makeNow && next.on) {
      const { data, error: e2 } = await supabase.rpc('admin_weekly_calls', { k: getAdminKey() })
      if (e2) toast(`Saved, but couldn't make the calls: ${e2.message}`, { type: 'error', duration: 7000 })
      else {
        const made = data?.made || []
        toast(made.length ? `Added ${made.length} call${made.length === 1 ? '' : 's'}: ${made.map(fmt).join(', ')}` : 'Saved. Every date in the next weeks already has an event.')
        if (made.length) onMade?.()
      }
    } else toast(next.on ? 'Saved' : 'Weekly call paused')
    setBusy(false)
    setOpen(false)
  }

  return (
    <div className={`adm-card adm-weekly${tpl.on ? ' ok' : ''}`}>
      <div className="adm-weekly-head">
        <div>
          <h2>Weekly call</h2>
          <p className="adm-weekly-sum">
            {tpl.on
              ? <>Every <b>{DAYS[tpl.weekday]}</b>{tpl.time ? <> at <b>{tpl.time}</b></> : ''}, made <b>{tpl.weeks} weeks</b> ahead as “{tpl.title}”. {tpl.zoom_url ? 'Zoom link included.' : <span style={{ color: 'var(--pink)' }}>No Zoom link set.</span>}</>
              : 'Off. Turn it on and the weekly call adds itself to the Calendar a few weeks ahead, with the time and Zoom link filled in.'}
          </p>
        </div>
        <div className="adm-weekly-actions">
          {tpl.on && <button className="adm-btn sm" disabled={busy} onClick={() => save({ ...tpl, on: false })}>Pause</button>}
          <button className="adm-btn sm" onClick={() => setOpen(o => !o)}>{open ? 'Close' : 'Edit'}</button>
        </div>
      </div>

      {open && (
        <>
          <div className="adm-form-grid">
            <div className="form-group">
              <label className="form-label" htmlFor="wk-day">Day</label>
              <select id="wk-day" className="form-input" value={tpl.weekday} onChange={e => set('weekday', Number(e.target.value))}>
                {DAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}
              </select>
            </div>
            <div className="form-group">
              <label className="form-label" htmlFor="wk-weeks">How far ahead</label>
              <select id="wk-weeks" className="form-input" value={tpl.weeks} onChange={e => set('weeks', Number(e.target.value))}>
                {[2, 3, 4, 6, 8].map(n => <option key={n} value={n}>{n} weeks</option>)}
              </select>
            </div>
            <div className="form-group full">
              <label className="form-label" htmlFor="wk-title">Title</label>
              <input id="wk-title" className="form-input" value={tpl.title} onChange={e => set('title', e.target.value)} placeholder="Weekly group call" />
            </div>
            <div className="form-group">
              <label className="form-label" htmlFor="wk-time">Time</label>
              <input id="wk-time" className="form-input" value={tpl.time} onChange={e => set('time', e.target.value)} placeholder="3:00pm EST" />
            </div>
            <div className="form-group">
              <label className="form-label" htmlFor="wk-dur">Length</label>
              <input id="wk-dur" className="form-input" value={tpl.duration} onChange={e => set('duration', e.target.value)} placeholder="90 min" />
            </div>
            <div className="form-group full">
              <label className="form-label" htmlFor="wk-zoom">Zoom link</label>
              <input id="wk-zoom" className="form-input" value={tpl.zoom_url} onChange={e => set('zoom_url', e.target.value)} placeholder="https://zoom.us/j/…" />
            </div>
          </div>
          <p className="adm-sub" style={{ marginTop: 12 }}>Add the host to a call’s title after it’s made (for example “w/ Declan”). Dates that already have an event, including “No call” notes, are left alone.</p>
          <div className="adm-weekly-actions" style={{ marginTop: 12 }}>
            <button className="adm-btn primary" disabled={busy || !tpl.title.trim()} onClick={() => save({ ...tpl, on: true }, true)}>{busy ? 'Saving…' : tpl.on ? 'Save and fill the calendar' : 'Turn on and fill the calendar'}</button>
          </div>
        </>
      )}
    </div>
  )
}

import { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { adminDb as supabase, getAdminKey } from './adminDb'
import { useAdmin } from './AdminContext'
import { PageHeader, EmptyState, Loading } from './ui'
import { OCCASIONS, HOLIDAYS, draftFor, occasionByKey, prettyEventDate } from '../../lib/occasions.js'
import { occasionEmail } from '../../lib/emails/occasionEmails.js'
import { announcementEmail } from '../../lib/emails/memberEmails'
import { splitPlan, planText, etDate, day2Clash, followUpOffset } from '../../lib/blast.js'

const fmt = ts => new Date(ts).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
const fmtWhen = ts => new Date(ts).toLocaleString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) + ' ET'

const api = body => fetch('/api/send-announcement', {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ k: getAdminKey(), ...body }),
}).then(async r => ({ ok: r.ok, status: r.status, j: await r.json().catch(() => ({})) }))

const whyFailed = (res) => res.j.error === 'not-configured' ? 'email sending isn’t set up on this deployment' : res.j.detail || res.j.error || `error ${res.status}`

// One line about where an emailed announcement's send stands.
function statusLine(s) {
  if (!s) return null
  const queued = s.total - s.sent - s.failed
  if (s.cancelled) return { text: `Stopped · ${s.sent} of ${s.total} sent` }
  if (s.failed > 0) return { text: `${s.failed} not sent: ${s.last_error || 'Resend error'}${s.sent ? ` · ${s.sent} sent` : ''}`, warn: true }
  if (queued > 0) return { text: `${s.sent} sent · ${queued} queued for the next 7 AM ET run` }
  return { text: `Sent to all ${s.total}` }
}

export default function AnnouncementsSection({ intent, clearIntent }) {
  const { counts, toast, refreshCounts, deleteWithUndo, isHidden } = useAdmin()
  const [items, setItems] = useState([])
  const [loading, setLoading] = useState(true)
  const [occasion, setOccasion] = useState('plain')
  const [holiday, setHoliday] = useState('holidays')
  const [subject, setSubject] = useState('')
  const [text, setText] = useState(() => (intent?.prefill && typeof intent.prefill === 'string' ? intent.prefill : ''))
  const [button, setButton] = useState('hub')
  const [eventId, setEventId] = useState('')
  const [events, setEvents] = useState([])
  const [blasts, setBlasts] = useState({ sent_today: 0, sends: [] })
  useEffect(() => { if (intent) clearIntent?.() }, [intent, clearIntent])
  const [posting, setPosting] = useState(false)
  const [testing, setTesting] = useState(false)
  const [postIt, setPostIt] = useState(true)
  const [emailIt, setEmailIt] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [preview, setPreview] = useState(false)
  const [retrying, setRetrying] = useState(null)
  const lastDraft = useRef({ subject: '', message: '' })

  const load = useCallback(async () => {
    const { data, error } = await supabase.from('announcements').select('*').order('created_at', { ascending: false })
    if (error) toast(`Couldn't load: ${error.message}`, { type: 'error', duration: 6000 })
    setItems(data || [])
    setLoading(false)
  }, [toast])

  const loadBlasts = useCallback(async () => {
    const res = await api({ mode: 'status' })
    if (res.ok && res.j && Array.isArray(res.j.sends)) setBlasts(res.j)
  }, [])

  useEffect(() => { load(); loadBlasts() }, [load, loadBlasts])

  useEffect(() => {
    const today = etDate(new Date())
    supabase.from('events').select('*').then(({ data }) => {
      setEvents((data || []).filter(e => e.event_date && e.event_date >= today).sort((a, b) => String(a.event_date).localeCompare(String(b.event_date))))
    })
  }, [])

  const event = useMemo(() => events.find(e => String(e.id) === String(eventId)) || null, [events, eventId])
  const eventSnapshot = event ? { title: event.title, event_date: event.event_date, time: event.time || '' } : null

  // Fill the draft when the occasion, holiday or call changes, unless the
  // message was typed by hand (empty or still the last draft = safe to replace).
  useEffect(() => {
    if (occasion === 'plain') { setButton('hub'); return }
    const untouched = !text.trim() || text === lastDraft.current.message
    const d = draftFor(occasion, { holiday, event: eventSnapshot })
    if (untouched) {
      setText(d.message)
      setSubject(d.subject)
      setButton(d.button)
      lastDraft.current = { subject: d.subject, message: d.message }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [occasion, holiday, eventId])

  const total = counts?.access || 0
  const plan = splitPlan(total, blasts.sent_today || 0)
  const offset = followUpOffset(new Date())
  const nextDay = offset === 1 ? 'tomorrow' : 'the day after tomorrow'
  const clash = button === 'rsvp' && event && day2Clash(event.event_date, plan, etDate(new Date()), offset)
  const fields = { occasion, holiday: occasion === 'holiday' ? holiday : null, subject, message: text.trim(), button, event: button === 'rsvp' ? eventSnapshot : null }
  const needsEvent = occasion !== 'plain' && button === 'rsvp' && !event
  const canSend = !!text.trim() && (occasion === 'plain' || !!subject.trim()) && !needsEvent && (postIt || emailIt)

  const previewHtml = useMemo(() => {
    if (!preview || !text.trim()) return ''
    return occasion === 'plain' ? announcementEmail({ message: text }).html : occasionEmail({ ...fields, first: 'Casey' }).html
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preview, occasion, holiday, subject, text, button, eventId])

  function resetForm() {
    setText(''); setSubject(''); setOccasion('plain'); setButton('hub'); setEventId('')
    setPostIt(true); setEmailIt(false); setConfirming(false); setPreview(false)
    lastDraft.current = { subject: '', message: '' }
  }

  // Emailing everyone can't be undone, so the form only opens a confirm box;
  // the send is a separate button inside that box (a double-click can't reach it).
  function post(e) {
    e.preventDefault()
    if (!canSend || posting) return
    if (emailIt) { setConfirming(true); return }
    doPost()
  }

  async function doPost() {
    if (!canSend || posting) return
    setPosting(true)
    const message = text.trim()
    let announcementId = null
    if (postIt) {
      const { data, error } = await supabase.from('announcements').insert([{ message, archived: false }])
      if (error) { setPosting(false); toast(`Couldn't post: ${error.message}`, { type: 'error', duration: 6000 }); return }
      announcementId = Array.isArray(data) && data[0]?.id ? String(data[0].id) : null
    }
    let note = 'Posted to the Bulletin Board'
    if (emailIt) {
      const res = await api({ mode: 'send', announcementId, ...fields })
      const lead = postIt ? 'Posted. ' : ''
      if (res.ok) {
        note = res.j.queued > 0 ? `${lead}Emailed ${res.j.sent} now; ${res.j.queued} go out ${nextDay} at 7 AM ET.` : `${lead}Emailed all ${res.j.sent}.`
        if (res.j.failed) note += ` ${res.j.failed} failed: use Retry under Email history.`
      } else {
        toast(`${postIt ? 'Posted, but the' : 'The'} email didn’t go out: ${whyFailed(res)}. Don’t send it again. Use Retry under Email history.`, { type: 'error', duration: 12000 })
        note = null
      }
    }
    setPosting(false)
    resetForm()
    if (note) toast(note)
    load(); loadBlasts(); refreshCounts()
  }

  async function sendTest() {
    if (!canSend) return
    setTesting(true)
    const res = await api({ mode: 'test', ...fields })
    setTesting(false)
    if (res.ok) toast(`Test sent to ${res.j.to}`)
    else toast(`Test didn’t send: ${whyFailed(res)}`, { type: 'error', duration: 8000 })
  }

  async function retry(sendId) {
    setRetrying(sendId)
    const res = await api({ mode: 'retry', sendId })
    setRetrying(null)
    if (res.ok) toast(res.j.sent ? `Sent ${res.j.sent} more` : 'Nothing to send right now. Today’s email limit may be used up.')
    else toast(`Retry failed: ${whyFailed(res)}`, { type: 'error', duration: 8000 })
    loadBlasts()
  }

  async function stop(sendId) {
    if (!window.confirm('Stop this email? No one else will get it. People who already got it keep it.')) return
    const res = await api({ mode: 'cancel', sendId })
    if (res.ok) toast('Stopped. No more emails go out for this post.')
    else toast(`Couldn’t stop it: ${whyFailed(res)}`, { type: 'error', duration: 8000 })
    loadBlasts()
  }

  async function setArchived(id, archived) {
    const { error } = await supabase.from('announcements').update({ archived }).eq('id', id)
    if (error) { toast(`Couldn't update: ${error.message}`, { type: 'error', duration: 6000 }); return }
    toast(archived ? 'Archived' : 'Restored')
    load(); refreshCounts()
  }

  const sendByAnnouncement = useMemo(() => {
    const m = new Map()
    for (const s of blasts.sends || []) if (s.announcement_id && !m.has(s.announcement_id)) m.set(s.announcement_id, s)
    return m
  }, [blasts])

  const visible = items.filter(a => !isHidden('announcements', a.id))
  const live = visible.filter(a => !a.archived)
  const archived = visible.filter(a => a.archived)
  const remove = a => deleteWithUndo({ table: 'announcements', id: a.id, label: 'announcement', onDone: load })

  const BlastControls = ({ s }) => (
    <>
      {s.failed > 0 && !s.cancelled && <button className="adm-btn sm" disabled={retrying === s.id} onClick={() => retry(s.id)}>{retrying === s.id ? 'Retrying…' : 'Retry'}</button>}
      {!s.cancelled && s.total - s.sent > 0 && <button className="adm-btn danger sm" onClick={() => stop(s.id)}>Stop the rest</button>}
    </>
  )

  const postById = useMemo(() => new Map(items.map(a => [String(a.id), a])), [items])
  const emailTitle = s => s.subject || (s.announcement_id && postById.get(s.announcement_id)?.message?.split('\n')[0]?.slice(0, 80)) || occasionByKey(s.occasion)?.label || 'Email'

  const BlastStatus = ({ a }) => {
    const s = sendByAnnouncement.get(String(a.id))
    const line = statusLine(s)
    if (!line) return null
    return (
      <div className="adm-row-meta" style={{ marginBottom: 12, display: 'flex', gap: 10, alignItems: 'center', color: line.warn ? 'var(--pink)' : 'var(--muted)' }}>
        <span>Email: {line.text}</span>
        <BlastControls s={s} />
      </div>
    )
  }

  const o = occasionByKey(occasion)
  const rest = plan.slice(1).reduce((a, b) => a + b, 0)

  return (
    <>
      <PageHeader title="Announcements" sub="Post to the Bulletin Board at the top of The Pad, email the login list, or both. Archive a post to take it down without losing it." />

      <form className="adm-card" style={{ marginBottom: 36 }} onSubmit={post}>
        <h2>New announcement or email</h2>

        <div className="adm-form-grid" style={{ marginTop: 12 }}>
          <div className="form-group">
            <label className="form-label" htmlFor="ann-occasion">Occasion</label>
            <select id="ann-occasion" className="form-select" value={occasion} onChange={e => { setOccasion(e.target.value); setConfirming(false) }}>
              {OCCASIONS.map(x => <option key={x.key} value={x.key}>{x.label}</option>)}
            </select>
          </div>
          {occasion === 'holiday' && (
            <div className="form-group">
              <label className="form-label" htmlFor="ann-holiday">Holiday</label>
              <select id="ann-holiday" className="form-select" value={holiday} onChange={e => setHoliday(e.target.value)}>
                {HOLIDAYS.map(h => <option key={h.key} value={h.key}>{h.label}</option>)}
              </select>
            </div>
          )}
        </div>

        {occasion !== 'plain' && (
          <div className="form-group" style={{ marginTop: 12 }}>
            <label className="form-label" htmlFor="ann-subject">Subject</label>
            <input id="ann-subject" className="form-input" value={subject} maxLength={200} onChange={e => setSubject(e.target.value)} />
          </div>
        )}

        <textarea className="form-textarea" style={{ minHeight: 140, marginTop: 12 }} value={text}
          onChange={e => setText(e.target.value)} placeholder="What do you want the community to know…" aria-label="Announcement message" />

        {occasion !== 'plain' && (
          <div className="form-group" style={{ marginTop: 12 }}>
            <span className="form-label">Button</span>
            <label className="adm-email-toggle" style={{ marginTop: 6 }}>
              <input type="radio" name="ann-button" checked={button === 'rsvp'} onChange={() => setButton('rsvp')} />
              <span>I’m in (RSVP to a call)</span>
            </label>
            {button === 'rsvp' && (
              <select className="form-select" style={{ marginTop: 8 }} value={eventId} onChange={e => setEventId(e.target.value)} aria-label="Call">
                <option value="">Pick the call…</option>
                {events.map(ev => <option key={ev.id} value={ev.id}>{prettyEventDate(ev.event_date)} · {ev.title}</option>)}
              </select>
            )}
            <label className="adm-email-toggle">
              <input type="radio" name="ann-button" checked={button === 'hub'} onChange={() => setButton('hub')} />
              <span>Open the hub</span>
            </label>
          </div>
        )}

        <label className="adm-email-toggle">
          <input type="checkbox" checked={postIt} onChange={e => { setPostIt(e.target.checked); setConfirming(false) }} />
          <span>Post it on the Bulletin Board</span>
        </label>
        <label className="adm-email-toggle">
          <input type="checkbox" checked={emailIt} onChange={e => { setEmailIt(e.target.checked); setConfirming(false) }} />
          <span>Email it to everyone on the login list{total ? ` (${total} people)` : ''}</span>
        </label>
        {emailIt && <div className="adm-row-meta" style={{ marginTop: 6 }}>{planText(plan, offset)}</div>}
        {!postIt && !emailIt && <div className="adm-row-meta" style={{ marginTop: 6 }}>Pick at least one: the Bulletin Board, email, or both.</div>}

        {emailIt && clash && (
          <div className="adm-place-box warn">
            <b>Heads up</b> This call falls on a day this email is still sending. Call reminders and this email share the 100-a-day limit.
          </div>
        )}

        {confirming && (
          <div className="adm-place-box warn" style={{ marginTop: 12 }}>
            <b>Send it?</b> This emails {plan[0] || 0} member{plan[0] === 1 ? '' : 's'} now from hello@theradpad.org.{rest ? ` The other ${rest} go out ${nextDay} at 7 AM ET.` : ''}{postIt ? '' : ' It won’t go on the Bulletin Board.'} It can’t be unsent.
            <div style={{ display: 'flex', gap: 10, marginTop: 12 }}>
              <button type="button" className="adm-btn" onClick={() => setConfirming(false)} disabled={posting}>Cancel</button>
              <button type="button" className="adm-btn primary" onClick={doPost} disabled={posting || !canSend}>{posting ? (postIt ? 'Posting and emailing…' : 'Emailing…') : (postIt ? 'Yes, post and email' : 'Yes, email it')}</button>
            </div>
          </div>
        )}

        <div style={{ display: 'flex', gap: 10, marginTop: 14, flexWrap: 'wrap' }}>
          <button type="submit" className="adm-btn primary" disabled={posting || !canSend || confirming}>
            {posting && !emailIt ? 'Posting…' : emailIt ? (postIt ? 'Post and email…' : 'Email it…') : 'Post to Bulletin Board'}
          </button>
          <button type="button" className="adm-btn" disabled={!text.trim()} onClick={() => setPreview(v => !v)}>{preview ? 'Hide preview' : 'Preview'}</button>
          <button type="button" className="adm-btn" disabled={testing || !canSend} onClick={sendTest}>{testing ? 'Sending test…' : 'Send me a test'}</button>
        </div>
        {needsEvent && text.trim() && <div className="adm-row-meta" style={{ marginTop: 8 }}>Pick the call for the I’m in button.</div>}

        {preview && previewHtml && (
          <iframe title={`${o?.label || 'Email'} preview`} sandbox="" srcDoc={previewHtml}
            style={{ width: '100%', height: 720, marginTop: 16, border: '1px solid var(--border)', borderRadius: 12, background: '#0D0A0E' }} />
        )}
      </form>

      {(blasts.sends || []).length > 0 && (
        <div className="adm-section">
          <div className="adm-label">Email history ({blasts.sends.length})</div>
          <div className="adm-list">
            {blasts.sends.map(s => {
              const line = statusLine(s)
              return (
                <div key={s.id} className="adm-approval" style={{ borderColor: line.warn ? 'rgba(255,45,120,0.35)' : 'var(--border)' }}>
                  <div className="adm-row-meta" style={{ marginBottom: 6 }}>
                    Started {fmtWhen(s.created_at)}{s.announcement_id ? (postById.has(s.announcement_id) ? ' · also on the Bulletin Board' : ' · its post was deleted') : ' · email only'}
                  </div>
                  <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 6 }}>{emailTitle(s)}</div>
                  <div className="adm-row-meta" style={{ color: line.warn ? 'var(--pink)' : 'var(--muted)', marginBottom: 6 }}>{line.text}</div>
                  {Array.isArray(s.batches) && s.batches.length > 0 && (
                    <div className="adm-row-meta" style={{ marginBottom: 10 }}>
                      {s.batches.map(b => `${b.count} on ${fmtWhen(b.at)}`).join(' · ')}
                    </div>
                  )}
                  <div style={{ display: 'flex', gap: 8 }}><BlastControls s={s} /></div>
                </div>
              )
            })}
          </div>
        </div>
      )}

      {loading ? <Loading /> : (
        <>
          <div className="adm-section">
            <div className="adm-label hot">Live ({live.length})</div>
            {live.length === 0 ? <EmptyState title="Nothing live right now">Post something above.</EmptyState> : (
              <div className="adm-list">
                {live.map(a => (
                  <div key={a.id} className="adm-approval" style={{ borderColor: 'rgba(255,45,120,0.2)', background: 'rgba(255,45,120,0.04)' }}>
                    <div className="adm-row-meta" style={{ color: 'var(--pink)', marginBottom: 8 }}>{fmt(a.created_at)}</div>
                    <div style={{ fontSize: 14, lineHeight: 1.6, whiteSpace: 'pre-wrap', marginBottom: 14 }}>{a.message}</div>
                    <BlastStatus a={a} />
                    <div style={{ display: 'flex', gap: 8 }}>
                      <button className="adm-btn sm" onClick={() => setArchived(a.id, true)}>Archive</button>
                      <button className="adm-btn danger sm" onClick={() => remove(a)}>Delete</button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {archived.length > 0 && (
            <div className="adm-section">
              <div className="adm-label">Archived ({archived.length})</div>
              <div className="adm-list">
                {archived.map(a => (
                  <div key={a.id} className="adm-approval" style={{ borderColor: 'var(--border)', opacity: 0.75 }}>
                    <div className="adm-row-meta" style={{ marginBottom: 8 }}>{fmt(a.created_at)}</div>
                    <div style={{ fontSize: 14, lineHeight: 1.6, whiteSpace: 'pre-wrap', color: 'var(--muted)', marginBottom: 14 }}>{a.message}</div>
                    <BlastStatus a={a} />
                    <div style={{ display: 'flex', gap: 8 }}>
                      <button className="adm-btn cyan sm" onClick={() => setArchived(a.id, false)}>Restore</button>
                      <button className="adm-btn danger sm" onClick={() => remove(a)}>Delete</button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </>
  )
}

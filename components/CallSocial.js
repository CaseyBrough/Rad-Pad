import { useState, useEffect, useCallback } from 'react'
import { supabase } from '../lib/supabase'
import { toast } from './Toaster'

// "I'm in" RSVP with faces, plus the topic box (questions members want covered,
// upvoted). Names and photos only: emails never reach the page.

const initials = name => String(name || '?').trim().split(/\s+/).map(p => p[0]).slice(0, 2).join('').toUpperCase()

export default function CallSocial({ eventId, topicsOpen = false }) {
  const [data, setData] = useState(null)
  const [busy, setBusy] = useState(false)
  const [draft, setDraft] = useState('')
  const [open, setOpen] = useState(topicsOpen)

  const load = useCallback(async () => {
    const { data: d } = await supabase.rpc('call_social', { p_event_ids: [eventId] })
    setData(d?.[eventId] || { going: 0, me: false, faces: [], topics: [] })
  }, [eventId])

  useEffect(() => { load() }, [load])

  async function rsvp() {
    setBusy(true)
    const { data: on, error } = await supabase.rpc('rsvp_toggle', { p_event: eventId })
    setBusy(false)
    if (error) { toast('Couldn’t save that. Try again.', { type: 'error' }); return }
    toast(on ? 'You’re in. We’ll email you a reminder the morning of the call.' : 'Removed your RSVP.')
    load()
  }

  async function addTopic(e) {
    e.preventDefault()
    const body = draft.trim()
    if (body.length < 3) return
    setBusy(true)
    const { error } = await supabase.rpc('topic_add', { p_event: eventId, p_body: body })
    setBusy(false)
    if (error) { toast(String(error.message).includes('too-many') ? 'You can add up to 3 topics per call.' : 'Couldn’t add that. Try again.', { type: 'error' }); return }
    setDraft('')
    load()
  }

  async function vote(id) {
    const { error } = await supabase.rpc('topic_vote', { p_topic: id })
    if (!error) load()
  }

  async function remove(id) {
    const { error } = await supabase.rpc('topic_remove', { p_topic: id })
    if (!error) load()
  }

  if (!data) return <div className="cs-wrap cs-loading" aria-hidden="true" />

  return (
    <div className="cs-wrap">
      <div className="cs-rsvp">
        <button type="button" className={`cs-btn${data.me ? ' on' : ''}`} onClick={rsvp} disabled={busy} aria-pressed={data.me}>
          {data.me ? '✓ You’re in' : 'I’m in'}
        </button>
        {data.faces.length > 0 && (
          <div className="cs-faces" aria-label={`${data.going} going`}>
            {data.faces.slice(0, 8).map((f, i) => f.photo
              ? <img key={i} src={f.photo} alt="" title={f.name || ''} />
              : <span key={i} title={f.name || ''}>{initials(f.name)}</span>)}
          </div>
        )}
        <span className="cs-count">{data.going ? `${data.going} going` : 'Be the first to say you’re coming'}</span>
      </div>

      <div className="cs-topics">
        <button type="button" className="cs-topics-toggle" onClick={() => setOpen(o => !o)} aria-expanded={open}>
          {open ? '▾' : '▸'} Topics for this call{data.topics.length ? ` (${data.topics.length})` : ''}
        </button>
        {open && (
          <>
            {data.topics.length > 0 && (
              <ul className="cs-topic-list">
                {data.topics.map(t => (
                  <li key={t.id}>
                    <button type="button" className={`cs-vote${t.voted ? ' on' : ''}`} onClick={() => vote(t.id)} aria-pressed={t.voted} aria-label={t.voted ? 'Remove your vote' : 'Vote for this topic'}>
                      ▲ <b>{t.votes}</b>
                    </button>
                    <span className="cs-topic-body">{t.body}{t.by && <small> · {t.by}</small>}</span>
                    {t.mine && <button type="button" className="cs-remove" onClick={() => remove(t.id)} aria-label="Remove your topic">×</button>}
                  </li>
                ))}
              </ul>
            )}
            <form className="cs-add" onSubmit={addTopic}>
              <input className="form-input" value={draft} onChange={e => setDraft(e.target.value)} maxLength={500}
                placeholder="A question or topic you want covered…" aria-label="Add a topic for this call" />
              <button type="submit" className="cs-btn" disabled={busy || draft.trim().length < 3}>Add</button>
            </form>
          </>
        )}
      </div>
    </div>
  )
}

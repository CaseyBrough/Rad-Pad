import { useState, useEffect, useCallback } from 'react'
import { adminDb as supabase, getAdminKey } from './adminDb'
import { useAdmin } from './AdminContext'
import { PageHeader, EmptyState, Loading } from './ui'

const fmt = ts => new Date(ts).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })

export default function AnnouncementsSection({ intent, clearIntent }) {
  const { counts, toast, refreshCounts, deleteWithUndo, isHidden } = useAdmin()
  const [items, setItems] = useState([])
  const [loading, setLoading] = useState(true)
  const [text, setText] = useState(() => (intent?.prefill && typeof intent.prefill === 'string' ? intent.prefill : ''))
  useEffect(() => { if (intent) clearIntent?.() }, [intent, clearIntent])
  const [posting, setPosting] = useState(false)
  const [emailIt, setEmailIt] = useState(false)
  const [confirming, setConfirming] = useState(false)

  const load = useCallback(async () => {
    const { data, error } = await supabase.from('announcements').select('*').order('created_at', { ascending: false })
    if (error) toast(`Couldn't load: ${error.message}`, { type: 'error', duration: 6000 })
    setItems(data || [])
    setLoading(false)
  }, [toast])

  useEffect(() => { load() }, [load])

  async function post(e) {
    e.preventDefault()
    if (!text.trim()) return
    // Emailing everyone can't be undone, so it takes a second, explicit click.
    if (emailIt && !confirming) { setConfirming(true); return }
    setPosting(true)
    const message = text.trim()
    const { error } = await supabase.from('announcements').insert([{ message, archived: false }])
    if (error) { setPosting(false); toast(`Couldn't post: ${error.message}`, { type: 'error', duration: 6000 }); return }
    let note = 'Posted to the Bulletin Board'
    if (emailIt) {
      const r = await fetch('/api/send-announcement', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ k: getAdminKey(), message }) })
      const j = await r.json().catch(() => ({}))
      if (r.ok) note = `Posted and emailed to ${j.sent} members`
      else {
        const why = j.error === 'not-configured' ? 'email sending isn’t set up on this deployment' : j.detail || j.error || `error ${r.status}`
        toast(`Posted, but the email didn’t go out${j.sent ? ` to everyone (${j.sent} sent)` : ''}: ${why}`, { type: 'error', duration: 9000 })
        note = null
      }
    }
    setPosting(false)
    setText(''); setEmailIt(false); setConfirming(false)
    if (note) toast(note)
    load(); refreshCounts()
  }

  async function setArchived(id, archived) {
    const { error } = await supabase.from('announcements').update({ archived }).eq('id', id)
    if (error) { toast(`Couldn't update: ${error.message}`, { type: 'error', duration: 6000 }); return }
    toast(archived ? 'Archived' : 'Restored')
    load(); refreshCounts()
  }

  const visible = items.filter(a => !isHidden('announcements', a.id))
  const live = visible.filter(a => !a.archived)
  const archived = visible.filter(a => a.archived)
  const remove = a => deleteWithUndo({ table: 'announcements', id: a.id, label: 'announcement', onDone: load })

  return (
    <>
      <PageHeader title="Announcements" sub="Posts on the Bulletin Board at the top of The Pad. Archive one to take it down without losing it." />

      <form className="adm-card" style={{ marginBottom: 36 }} onSubmit={post}>
        <h2>Post an announcement</h2>
        <textarea className="form-textarea" style={{ minHeight: 110, marginTop: 12 }} value={text}
          onChange={e => setText(e.target.value)} placeholder="What do you want the community to know…" aria-label="Announcement message" />
        <label className="adm-email-toggle">
          <input type="checkbox" checked={emailIt} onChange={e => { setEmailIt(e.target.checked); setConfirming(false) }} />
          <span>Also email it to everyone on the login list{counts?.access ? ` (${counts.access} people)` : ''}</span>
        </label>
        {confirming && (
          <div className="adm-place-box warn" style={{ marginTop: 12 }}>
            <b>Send it?</b> This emails {counts?.access || 'every'} member{counts?.access === 1 ? '' : 's'} from hello@theradpad.org right now. It can’t be unsent.
          </div>
        )}
        <div style={{ display: 'flex', gap: 10, marginTop: 14 }}>
          <button type="submit" className="adm-btn primary" disabled={posting || !text.trim()}>
            {posting ? (emailIt ? 'Posting and emailing…' : 'Posting…') : confirming ? `Yes, post and email ${counts?.access || ''}`.trim() : emailIt ? 'Post and email' : 'Post to Bulletin Board'}
          </button>
          {confirming && !posting && <button type="button" className="adm-btn" onClick={() => setConfirming(false)}>Cancel</button>}
        </div>
      </form>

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

import { useState, useEffect, useCallback } from 'react'
import { supabase } from '../lib/supabase'
import { toast } from './Toaster'

const initials = n => String(n || '?').trim().split(/\s+/).map(p => p[0]).slice(0, 2).join('').toUpperCase()
const ago = iso => { const d = Math.floor((Date.now() - new Date(iso).getTime()) / 864e5); return d <= 0 ? 'today' : d === 1 ? 'yesterday' : `${d}d ago` }

// Members share wins; others cheer them on.
export default function WinsWall({ limit = 6 }) {
  const [wins, setWins] = useState(null)
  const [draft, setDraft] = useState('')
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => { const { data } = await supabase.rpc('wins_list', { p_limit: limit }); setWins(Array.isArray(data) ? data : []) }, [limit])
  useEffect(() => { load() }, [load])

  async function add(e) {
    e.preventDefault()
    if (draft.trim().length < 3) return
    setBusy(true)
    const { error } = await supabase.rpc('win_add', { p_body: draft })
    setBusy(false)
    if (error) { toast(String(error.message).includes('too-many') ? 'Three wins a day max. Save some for tomorrow.' : 'Couldn’t post that. Try again.', { type: 'error' }); return }
    setDraft(''); setOpen(false); toast('Win posted. Nice work.'); load()
  }
  async function cheer(id) { await supabase.rpc('win_cheer', { p_win: id }); load() }
  async function remove(id) { await supabase.rpc('win_remove', { p_win: id }); load() }

  if (wins === null) return null
  return (
    <section className="wins" aria-label="Member wins">
      <div className="wins-head">
        <div>
          <div className="section-label" style={{ marginBottom: 4 }}>Wins wall</div>
          <div className="wins-title">What members are winning</div>
        </div>
        {!open && <button type="button" className="cs-btn" onClick={() => setOpen(true)}>Share a win</button>}
      </div>
      {open && (
        <form className="cs-add" onSubmit={add} style={{ marginBottom: 14 }}>
          <input className="form-input" autoFocus value={draft} onChange={e => setDraft(e.target.value)} maxLength={600} placeholder="Signed a retainer, first $10k month, booked a dream client…" aria-label="Your win" />
          <button type="submit" className="cs-btn" disabled={busy || draft.trim().length < 3}>Post</button>
          <button type="button" className="cs-topics-toggle" onClick={() => setOpen(false)}>Cancel</button>
        </form>
      )}
      {wins.length === 0 ? (
        <p className="wins-empty">No wins posted yet. Be the first. Small ones count.</p>
      ) : (
        <ul className="wins-list">
          {wins.map(w => (
            <li key={w.id}>
              {w.photo ? <img src={w.photo} alt="" /> : <i>{initials(w.name)}</i>}
              <div className="wins-body">
                <div><b>{w.name || 'A member'}</b> <small>{ago(w.created_at)}</small></div>
                <p>{w.body}</p>
              </div>
              <button type="button" className={`wins-cheer${w.cheered ? ' on' : ''}`} onClick={() => cheer(w.id)} aria-pressed={w.cheered} aria-label="Cheer this win">🔥 {w.cheers || ''}</button>
              {w.mine && <button type="button" className="cs-remove" onClick={() => remove(w.id)} aria-label="Remove your win">×</button>}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

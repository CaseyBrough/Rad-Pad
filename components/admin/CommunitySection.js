import { useState, useEffect, useCallback } from 'react'
import { adminDb as supabase, getAdminKey } from './adminDb'
import { useAdmin } from './AdminContext'
import { PageHeader, EmptyState, Loading, SearchBox, matches } from './ui'

// Moderation for what members post themselves: the gig board, the wins wall,
// and the questions people ask Ask the Pad.
const TABS = [
  { id: 'gigs', label: 'Gig board' },
  { id: 'wins', label: 'Wins' },
  { id: 'asks', label: 'Ask the Pad' },
]
const RPC = { gigs: 'admin_gigs', wins: 'admin_wins', asks: 'admin_ask_log' }
const KIND = { need: 'Needs crew', offer: 'Available', referral: 'Referral' }

const when = ts => new Date(ts).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })

export default function CommunitySection() {
  const { toast } = useAdmin()
  const [tab, setTab] = useState('gigs')
  const [rows, setRows] = useState({})
  const [q, setQ] = useState('')

  const load = useCallback(async t => {
    const { data, error } = await supabase.rpc(RPC[t], { k: getAdminKey() })
    if (error) { toast(`Couldn't load: ${error.message}`, { type: 'error', duration: 6000 }); return }
    setRows(r => ({ ...r, [t]: data || [] }))
  }, [toast])

  useEffect(() => { TABS.forEach(t => load(t.id)) }, [load])

  // Ask the Pad on/off. Each question costs about $0.08–0.15 in Claude usage.
  const [askOn, setAskOn] = useState(null)
  useEffect(() => {
    supabase.from('site_settings').select('key,value').eq('key', 'ask_enabled').maybeSingle().then(({ data }) => setAskOn(data?.value === 'true'))
  }, [])
  async function setAsk(on) {
    const { error } = await supabase.from('site_settings').upsert([{ key: 'ask_enabled', value: on ? 'true' : 'false' }])
    if (error) { toast(`Couldn't change it: ${error.message}`, { type: 'error', duration: 6000 }); return }
    setAskOn(on)
    toast(on ? 'Ask the Pad is on for members' : 'Ask the Pad is paused')
  }

  async function act(fn, args, note, t) {
    const { error } = await supabase.rpc(fn, { k: getAdminKey(), ...args })
    if (error) { toast(`Couldn't update: ${error.message}`, { type: 'error', duration: 6000 }); return }
    toast(note)
    load(t)
  }

  const list = (rows[tab] || []).filter(r => matches(q, r.title, r.details, r.body, r.question, r.name, r.poster, r.location))
  const count = t => (rows[t] || []).filter(r => t === 'gigs' ? r.status === 'open' : t === 'wins' ? !r.hidden : true).length

  return (
    <>
      <PageHeader title="Community" sub="Gigs, wins and questions members post in the hub." />
      <div className="adm-comm-tabs">
        {TABS.map(t => (
          <button key={t.id} type="button" className={`adm-btn sm${tab === t.id ? ' cyan' : ''}`} onClick={() => { setTab(t.id); setQ('') }}>
            {t.label}{rows[t.id] ? ` · ${count(t.id)}` : ''}
          </button>
        ))}
        <div style={{ flex: 1, minWidth: 180 }}><SearchBox value={q} onChange={setQ} placeholder="Search" /></div>
      </div>

      {tab === 'asks' && askOn !== null && (
        <div className={`adm-card${askOn ? ' ok' : ''}`} style={{ marginBottom: 14 }}>
          <div className="adm-weekly-head">
            <div>
              <h2>Ask the Pad is {askOn ? 'on' : 'paused'}</h2>
              <p>{askOn
                ? 'Members see it in the menu and on Home. Each question costs about $0.08–0.15 in Claude usage (up to 15 per member a day).'
                : 'Hidden from the menu and Home, and the server refuses questions, so it costs nothing. Turn it on any time.'}</p>
            </div>
            <button className={`adm-btn${askOn ? '' : ' primary'}`} onClick={() => setAsk(!askOn)}>{askOn ? 'Pause it' : 'Turn it on'}</button>
          </div>
        </div>
      )}

      {!rows[tab] ? <Loading /> : list.length === 0 ? (
        <EmptyState title={q ? 'Nothing matches' : tab === 'gigs' ? 'No gigs yet' : tab === 'wins' ? 'No wins yet' : 'No questions yet'}>
          {!q && (tab === 'asks' ? 'Questions show here once members use Ask the Pad.' : 'Members post these from the hub.')}
        </EmptyState>
      ) : (
        <div className="adm-comm-list">
          {tab === 'gigs' && list.map(g => (
            <div key={g.id} className={`adm-card adm-comm-row${g.status !== 'open' ? ' dim' : ''}`}>
              <div className="adm-comm-main">
                <div className="adm-comm-meta">
                  <span className="adm-chip cyan">{KIND[g.kind] || g.kind}</span>
                  {g.status !== 'open' && <span className="adm-chip pink">{g.status}</span>}
                  <span>{g.poster || 'Unknown member'} · {when(g.created_at)}{g.location ? ` · ${g.location}` : ''}</span>
                </div>
                <b>{g.title}</b>
                {g.details && <p>{g.details}</p>}
                <small>{g.interested || 0} interested{g.budget ? ` · ${g.budget}` : ''}{g.when_text ? ` · ${g.when_text}` : ''}</small>
              </div>
              <div className="adm-comm-actions">
                {g.status === 'hidden'
                  ? <button className="adm-btn sm" onClick={() => act('admin_gig_status', { p_gig: g.id, p_status: 'open' }, 'Gig is back on the board', 'gigs')}>Restore</button>
                  : <button className="adm-btn sm danger" onClick={() => act('admin_gig_status', { p_gig: g.id, p_status: 'hidden' }, 'Gig hidden from members', 'gigs')}>Hide</button>}
                {g.status === 'open' && <button className="adm-btn sm" onClick={() => act('admin_gig_status', { p_gig: g.id, p_status: 'filled' }, 'Marked filled', 'gigs')}>Mark filled</button>}
              </div>
            </div>
          ))}

          {tab === 'wins' && list.map(w => (
            <div key={w.id} className={`adm-card adm-comm-row${w.hidden ? ' dim' : ''}`}>
              <div className="adm-comm-main">
                <div className="adm-comm-meta">
                  {w.hidden && <span className="adm-chip pink">hidden</span>}
                  <span>{w.name || 'Unknown member'} · {when(w.created_at)} · 🔥 {w.cheers || 0}</span>
                </div>
                <p>{w.body}</p>
              </div>
              <div className="adm-comm-actions">
                {w.hidden
                  ? <button className="adm-btn sm" onClick={() => act('admin_win_hide', { p_win: w.id, p_hidden: false }, 'Win restored', 'wins')}>Restore</button>
                  : <button className="adm-btn sm danger" onClick={() => act('admin_win_hide', { p_win: w.id, p_hidden: true }, 'Win hidden from members', 'wins')}>Hide</button>}
              </div>
            </div>
          ))}

          {tab === 'asks' && list.map(a => (
            <div key={a.id} className="adm-card adm-comm-row">
              <div className="adm-comm-main">
                <div className="adm-comm-meta"><span>{a.name || 'Unknown member'} · {when(a.created_at)}</span></div>
                <p>{a.question}</p>
              </div>
            </div>
          ))}
        </div>
      )}
    </>
  )
}

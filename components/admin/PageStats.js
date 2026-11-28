import { useState, useEffect } from 'react'
import { adminDb as supabase, getAdminKey } from './adminDb'

const LABEL = { '/': 'Home', '/recordings': 'Recordings', '/calendar': 'Calendar', '/directory': 'Directory', '/map': 'Map', '/the-pad': 'The Pad', '/resources': 'Resources', '/links': 'Links', '/ask': 'Ask the Pad', '/gigs': 'Gig Board', '/pricing': 'Pricing', '/welcome': 'Welcome' }

// What members open in the hub, counted by the hub itself (members only,
// repeats within 10 minutes ignored). Started 2026-11-28, so early numbers are small.
export default function PageStats({ go }) {
  const [days, setDays] = useState(30)
  const [d, setD] = useState(null)
  useEffect(() => {
    let alive = true
    setD(null)
    supabase.rpc('admin_page_stats', { k: getAdminKey(), p_days: days }).then(({ data }) => { if (alive) setD(data || { views: 0, people: 0, pages: [], recordings: [], by_day: [] }) })
    return () => { alive = false }
  }, [days])

  // One bar per day, so quiet days show as gaps.
  const bars = []
  if (d) {
    const byDay = new Map((d.by_day || []).map(x => [x.day, x.people]))
    const max = Math.max(1, ...byDay.values())
    for (let i = days - 1; i >= 0; i--) {
      const t = new Date(Date.now() - i * 86400000)
      const key = t.toLocaleDateString('en-CA', { timeZone: 'America/New_York' })
      bars.push({ key, h: ((byDay.get(key) || 0) / max) * 100, n: byDay.get(key) || 0 })
    }
  }

  return (
    <div className="adm-section">
      <div className="adm-label" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span>What members open</span>
        <span className="adm-stats-days">
          {[7, 30, 90].map(n => <button key={n} className={`adm-btn sm${days === n ? ' cyan' : ''}`} onClick={() => setDays(n)}>{n} days</button>)}
        </span>
      </div>
      <div className="adm-card">
        {!d ? <p>Loading…</p> : d.views === 0 ? (
          <p>No visits counted yet. The hub started counting on Nov 28, 2026; numbers show here as members sign in.</p>
        ) : (
          <>
            <p><b style={{ color: 'var(--text)' }}>{d.people}</b> member{d.people === 1 ? '' : 's'} opened <b style={{ color: 'var(--text)' }}>{d.views}</b> page{d.views === 1 ? '' : 's'} in the last {days} days. Bars show members per day.</p>
            <div className="adm-spark" aria-hidden="true">{bars.map(b => <i key={b.key} title={`${b.key}: ${b.n}`} style={{ height: `${Math.max(b.h, b.n ? 6 : 1)}%`, opacity: b.n ? 1 : 0.25 }} />)}</div>
            <div className="adm-stats-cols">
              <div>
                <div className="adm-label" style={{ marginTop: 0 }}>Pages</div>
                <ul className="adm-stats-list">
                  {d.pages.map(p => <li key={p.path}><span>{LABEL[p.path] || p.path}</span><b>{p.people} {p.people === 1 ? 'person' : 'people'} · {p.views}</b></li>)}
                </ul>
              </div>
              <div>
                <div className="adm-label" style={{ marginTop: 0 }}>Recordings opened</div>
                {d.recordings.length === 0 ? <p>None yet.</p> : (
                  <ul className="adm-stats-list">
                    {d.recordings.map(r => <li key={r.id}><span title={r.title}>{r.title}</span><b>{r.people} {r.people === 1 ? 'person' : 'people'}</b></li>)}
                  </ul>
                )}
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  )
}

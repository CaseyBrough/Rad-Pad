import { useState, useEffect, useCallback } from 'react'
import { adminDb as supabase, getAdminKey } from './adminDb'

// Inside the event panel: who said they're coming, and the topic box (hide
// anything off-topic). Members see hidden topics disappear.
export default function EventSocial({ id }) {
  const [data, setData] = useState(null)
  const load = useCallback(async () => {
    const { data: d } = await supabase.rpc('admin_call_social', { k: getAdminKey(), p_event: id })
    setData(d || { rsvps: [], topics: [] })
  }, [id])
  useEffect(() => { if (id) load() }, [id, load])
  if (!id || !data) return null

  async function hide(t) {
    await supabase.rpc('admin_topic_hide', { k: getAdminKey(), p_topic: t.id, p_hidden: !t.hidden })
    load()
  }

  const topics = [...data.topics].sort((a, b) => b.votes - a.votes)
  return (
    <div className="adm-social">
      <div className="adm-social-col">
        <div className="form-label">Going ({data.rsvps.length})</div>
        {data.rsvps.length === 0 ? <p className="adm-notes-sub">No RSVPs yet.</p> : (
          <div className="adm-social-names">{data.rsvps.map(r => <span key={r.email} title={r.email}>{r.name || r.email}</span>)}</div>
        )}
      </div>
      <div className="adm-social-col">
        <div className="form-label">Topics ({topics.length})</div>
        {topics.length === 0 ? <p className="adm-notes-sub">No topics yet.</p> : (
          <ul className="adm-social-topics">
            {topics.map(t => (
              <li key={t.id} className={t.hidden ? 'hidden' : ''}>
                <b>▲ {t.votes}</b>
                <span>{t.body}{t.name ? <small> · {t.name}</small> : null}</span>
                <button type="button" className="adm-btn sm" onClick={() => hide(t)}>{t.hidden ? 'Show' : 'Hide'}</button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}

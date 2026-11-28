import { useState } from 'react'
import Link from 'next/link'
import Layout from '../components/Layout'
import { memberAuthHeader } from '../lib/memberAuth'
import { useFlags } from '../lib/features'

const EXAMPLES = [
  'How do members price raw footage buyouts?',
  'What do people charge for a retainer?',
  'How do I find and train a video editor?',
  'What LinkedIn outreach has worked for members?',
]

const stamp = s => { const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = Math.floor(s % 60); return h ? `${h}:${String(m).padStart(2, '0')}:${String(x).padStart(2, '0')}` : `${m}:${String(x).padStart(2, '0')}` }
const short = t => String(t || '').split(/\s[|–—-]\s/)[0].slice(0, 48)

// Turns [[id@seconds]] markers into small links to that moment in the call.
function Answer({ text, sources }) {
  const byKey = new Map(sources.map(s => [`${s.recording_id}@${s.start_s}`, s]))
  const parts = text.split(/(\[\[[0-9a-f-]{36}@\d+\]\])/g)
  return (
    <div className="ask-answer">
      {parts.map((p, i) => {
        const m = p.match(/^\[\[([0-9a-f-]{36})@(\d+)\]\]$/)
        if (!m) return <span key={i}>{p}</span>
        const src = byKey.get(`${m[1]}@${m[2]}`)
        if (!src) return null
        return <Link key={i} className="ask-cite" href={`/recordings?v=${src.recording_id}&t=${src.start_s}`} title={src.title}>{short(src.title)} · {stamp(src.start_s)}</Link>
      })}
    </div>
  )
}

export default function Ask() {
  const [q, setQ] = useState('')
  const [busy, setBusy] = useState(false)
  const [thread, setThread] = useState([]) // [{ q, answer, sources, error }]
  const [left, setLeft] = useState(null)
  const flags = useFlags()

  async function ask(question) {
    const text = (question ?? q).trim()
    if (text.length < 4 || busy) return
    setBusy(true); setQ('')
    setThread(t => [{ q: text, pending: true }, ...t])
    try {
      const r = await fetch('/api/ask', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(await memberAuthHeader()) }, body: JSON.stringify({ question: text }) })
      const j = await r.json().catch(() => ({}))
      setThread(t => [{ q: text, ...(r.ok ? { answer: j.answer, sources: j.sources || [] } : { error: j.detail || (j.error === 'not-configured' ? 'Ask the Pad isn’t switched on yet.' : 'Something went wrong. Try again.') }) }, ...t.slice(1)])
      if (r.ok && typeof j.left === 'number') setLeft(j.left)
    } catch {
      setThread(t => [{ q: text, error: 'Couldn’t reach the hub. Check your connection.' }, ...t.slice(1)])
    }
    setBusy(false)
  }

  return (
    <Layout>
      <div className="section-label">Ask the Pad</div>
      <div className="section-title">Ask anything we’ve covered</div>
      <p className="section-desc">Answers come from every recorded call, with links to the exact moment so you can hear it straight from the member who said it.</p>

      {flags && !flags.ask ? (
        <div className="gig-empty" style={{ marginTop: 8 }}>
          <b>Ask the Pad is paused for now.</b>
          <span>Search the <Link href="/recordings">recordings</Link> by topic, or bring your question to the next call.</span>
        </div>
      ) : (<>

      <form className="ask-box" onSubmit={e => { e.preventDefault(); ask() }}>
        <textarea className="form-textarea" value={q} onChange={e => setQ(e.target.value)} maxLength={500} placeholder="e.g. How do members handle scope creep?"
          onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); ask() } }} aria-label="Your question" />
        <div className="ask-row">
          <span className="ask-hint">{left != null ? `${left} questions left today` : 'Searches the transcripts of the recorded calls.'}</span>
          <button type="submit" className="btn-join" disabled={busy || q.trim().length < 4}>{busy ? 'Searching the calls…' : 'Ask'}</button>
        </div>
      </form>

      {thread.length === 0 && (
        <div className="ask-examples">
          {EXAMPLES.map(e => <button key={e} type="button" onClick={() => ask(e)} disabled={busy}>{e}</button>)}
        </div>
      )}

      <div className="ask-thread">
        {thread.map((t, i) => (
          <article key={thread.length - i} className="ask-item">
            <div className="ask-q">{t.q}</div>
            {t.pending ? <div className="ask-pending"><span className="shimmer" /> Reading through the calls…</div>
              : t.error ? <div className="ask-error">{t.error}</div>
              : <>
                  <Answer text={t.answer} sources={t.sources} />
                  {t.sources.length > 0 && (
                    <div className="ask-sources">
                      <div className="ask-sources-label">From these calls</div>
                      {t.sources.map(s => (
                        <Link key={`${s.recording_id}@${s.start_s}`} href={`/recordings?v=${s.recording_id}&t=${s.start_s}`}>
                          <b>{stamp(s.start_s)}</b> {s.title}{s.date ? <small> · {s.date}</small> : null}
                        </Link>
                      ))}
                    </div>
                  )}
                </>}
          </article>
        ))}
      </div>
      </>)}
    </Layout>
  )
}

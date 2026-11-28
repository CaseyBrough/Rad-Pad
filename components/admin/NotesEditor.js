import { useState } from 'react'
import { getAdminKey } from './adminDb'

// Call notes inside the recording panel: draft with Claude from the transcript,
// then edit. Saved with the rest of the recording ("Save changes").

const fmt = s => {
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = Math.floor(s % 60)
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}`
}
const parseTime = str => {
  const parts = String(str).split(':').map(Number)
  if (parts.some(n => !Number.isFinite(n))) return null
  return parts.reduce((acc, n) => acc * 60 + n, 0)
}

export const chaptersToText = ch => (ch || []).map(c => `${fmt(c.t)} ${c.title}`).join('\n')
export const textToChapters = text => String(text || '').split('\n').map(l => l.trim()).filter(Boolean).map(l => {
  const m = l.match(/^(\d{1,2}(?::\d{2}){1,2})\s+(.+)$/)
  return m && parseTime(m[1]) != null ? { t: parseTime(m[1]), title: m[2].trim() } : null
}).filter(Boolean)

export async function draftNotes(recordingId, transcript) {
  const r = await fetch('/api/draft-notes', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ k: getAdminKey(), recording_id: recordingId, transcript: transcript || undefined }),
  })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw Object.assign(new Error(j.detail || j.error || `error ${r.status}`), { code: j.error })
  return j
}

export default function NotesEditor({ id, form, setField, toast, onRecap }) {
  const notes = form.notes || null
  const [busy, setBusy] = useState(false)
  const [paste, setPaste] = useState(null) // null = hidden, '' = open
  const [chText, setChText] = useState(() => chaptersToText(notes?.chapters))

  const set = patch => setField('notes', { ...(notes || {}), ...patch })

  async function run(transcript) {
    if (!id) return
    setBusy(true)
    try {
      const j = await draftNotes(id, transcript)
      setField('notes', j.notes)
      setChText(chaptersToText(j.notes.chapters))
      setPaste(null)
      toast(`Notes drafted from the ${j.source === 'pasted' ? 'pasted' : j.source === 'youtube' ? 'YouTube' : 'saved'} transcript and saved`)
    } catch (e) {
      if (e.code === 'no-transcript') setPaste('')
      toast(e.message, { type: 'error', duration: 9000 })
    }
    setBusy(false)
  }

  return (
    <div className="adm-notes full">
      <div className="adm-notes-head">
        <div>
          <div className="form-label" style={{ marginBottom: 2 }}>Call notes</div>
          <div className="adm-notes-sub">{notes?.summary ? `Drafted ${notes.drafted_at ? new Date(notes.drafted_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : ''}. Members see these under the video.` : id ? 'Summary, takeaways and chapters members can jump to.' : 'Save the recording first, then draft notes.'}</div>
        </div>
        {id && (
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="adm-btn cyan sm" disabled={busy} onClick={() => run()}>{busy ? 'Drafting… (about a minute)' : notes?.summary ? 'Redraft' : 'Draft notes'}</button>
            {!busy && paste === null && <button type="button" className="adm-btn sm" onClick={() => setPaste('')}>Paste transcript</button>}
          </div>
        )}
      </div>

      {paste !== null && (
        <div style={{ marginTop: 12 }}>
          <textarea className="form-textarea" style={{ minHeight: 120 }} value={paste} onChange={e => setPaste(e.target.value)}
            placeholder="Paste the Zoom or YouTube transcript here. Timestamps help the chapters line up." />
          <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
            <button type="button" className="adm-btn primary sm" disabled={busy || paste.trim().length < 200} onClick={() => run(paste)}>Draft from this transcript</button>
            <button type="button" className="adm-btn sm" onClick={() => setPaste(null)}>Cancel</button>
          </div>
        </div>
      )}

      {notes?.summary != null && (
        <div className="adm-form-grid" style={{ marginTop: 14 }}>
          <div className="form-group full">
            <label className="form-label">Summary</label>
            <textarea className="form-textarea" value={notes.summary || ''} onChange={e => set({ summary: e.target.value })} />
          </div>
          <div className="form-group full">
            <label className="form-label">Takeaways <span className="adm-opt">(one per line)</span></label>
            <textarea className="form-textarea" value={(notes.takeaways || []).join('\n')} onChange={e => set({ takeaways: e.target.value.split('\n').map(t => t.replace(/^[-•]\s*/, '')).filter((t, i, a) => t.trim() || i < a.length - 1) })} />
          </div>
          <div className="form-group full">
            <label className="form-label">Chapters <span className="adm-opt">(one per line: 12:30 Title)</span></label>
            <textarea className="form-textarea" value={chText} onChange={e => { setChText(e.target.value); set({ chapters: textToChapters(e.target.value) }) }} />
          </div>
          {onRecap && (
            <div className="full">
              <button type="button" className="adm-btn sm" onClick={() => onRecap(notes)}>Post a recap to the bulletin…</button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

// Announcement text for a recording's recap.
export function recapText(rec, notes) {
  const lines = [`📼 Recap: ${rec.title}`, '', notes.summary || '']
  if (notes.takeaways?.length) lines.push('', 'Takeaways:', ...notes.takeaways.map(t => `• ${t}`))
  lines.push('', `Watch it: https://www.theradpad.org/recordings?v=${rec.id}`)
  return lines.join('\n')
}

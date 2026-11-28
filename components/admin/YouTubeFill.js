import { useState } from 'react'
import { getAdminKey } from './adminDb'

const fmtLength = s => {
  if (!s) return ''
  const h = Math.floor(s / 3600), m = Math.round((s % 3600) / 60)
  return h ? `${h}h ${String(m).padStart(2, '0')}m` : `${m}m`
}

// "Fill in from YouTube": title, date and length from the pasted link. Only empty
// fields are filled, unless `overwrite` is ticked, so nothing typed gets lost.
export default function YouTubeFill({ form, setField, toast }) {
  const [busy, setBusy] = useState(false)
  async function fill() {
    setBusy(true)
    try {
      const r = await fetch('/api/youtube-meta', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ k: getAdminKey(), url: form.video_url }) })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.detail || (j.error === 'not-youtube' ? 'That is not a YouTube link.' : j.error) || `error ${r.status}`)
      const got = []
      const put = (key, val, label) => { if (val && !String(form[key] || '').trim()) { setField(key, val); got.push(label) } }
      put('title', j.title, 'title')
      put('date', j.date, 'date')
      put('duration', fmtLength(j.seconds), 'length')
      if (got.length) toast(`Filled in ${got.join(', ')}${!j.date || !j.seconds ? '. YouTube didn’t share the ' + [!j.date && 'date', !j.seconds && 'length'].filter(Boolean).join(' or ') : ''}`)
      else toast(j.title ? 'Those fields are already filled in.' : 'YouTube didn’t share any details.', { type: j.title ? undefined : 'error' })
    } catch (e) {
      toast(`Couldn’t read the video: ${e.message}`, { type: 'error', duration: 7000 })
    }
    setBusy(false)
  }
  return (
    <button type="button" className="adm-btn cyan sm" onClick={fill} disabled={busy}>
      {busy ? 'Reading YouTube…' : 'Fill in from YouTube'}
    </button>
  )
}

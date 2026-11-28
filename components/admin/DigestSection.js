import { useState, useEffect, useCallback } from 'react'
import { adminDb as supabase, getAdminKey } from './adminDb'
import { useAdmin } from './AdminContext'
import { PageHeader } from './ui'

const post = async body => {
  const r = await fetch('/api/digest', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ k: getAdminKey(), ...body }) })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(j.error === 'not-configured' ? 'Email sending isn’t set up on this deployment.' : j.detail || j.error || `error ${r.status}`)
  return j
}

export default function DigestSection() {
  const { counts, toast } = useAdmin()
  const [intro, setIntro] = useState('')
  const [preview, setPreview] = useState(null)
  const [loading, setLoading] = useState(true)
  const [testTo, setTestTo] = useState('hello@theradpad.org')
  const [busy, setBusy] = useState(null)
  const [confirming, setConfirming] = useState(false)
  const [lastSent, setLastSent] = useState(null)

  const refresh = useCallback(async (text = intro) => {
    setLoading(true)
    try { setPreview(await post({ action: 'preview', intro: text })) } catch (e) { toast(`Couldn’t build the preview: ${e.message}`, { type: 'error', duration: 7000 }) }
    setLoading(false)
  }, [intro, toast])

  useEffect(() => {
    refresh('')
    supabase.from('site_settings').select('key,value').eq('key', 'digest_last_sent').maybeSingle().then(({ data }) => setLastSent(data?.value || null))
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  async function sendTest() {
    setBusy('test')
    try { await post({ action: 'test', intro, to: testTo }); toast(`Test sent to ${testTo}`) } catch (e) { toast(e.message, { type: 'error', duration: 7000 }) }
    setBusy(null)
  }
  async function sendAll() {
    setBusy('send')
    try { const j = await post({ action: 'send', intro }); toast(`Weekly email sent to ${j.sent} members`); setLastSent(new Date().toISOString()); setConfirming(false) } catch (e) { toast(e.message, { type: 'error', duration: 9000 }) }
    setBusy(null)
  }

  const s = preview?.stats
  const ago = lastSent ? Math.floor((Date.now() - new Date(lastSent).getTime()) / 864e5) : null
  return (
    <>
      <PageHeader title="Weekly Email" sub="One email a week: the next calls, new recordings, new members and perks. It builds itself from the hub; add a note at the top if you want." />

      <div className="adm-digest">
        <div className="adm-digest-side">
          <div className="adm-card">
            <div className="form-label">Last sent</div>
            <p style={{ marginTop: 4 }}>{lastSent ? `${new Date(lastSent).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })} (${ago === 0 ? 'today' : `${ago} day${ago === 1 ? '' : 's'} ago`})` : 'Never'}</p>
            {s && <p className="adm-notes-sub" style={{ marginTop: 10 }}>This week: {s.calls} call{s.calls === 1 ? '' : 's'}, {s.recordings} recording{s.recordings === 1 ? '' : 's'}, {s.newMembers} new member{s.newMembers === 1 ? '' : 's'}, {s.perks} perk{s.perks === 1 ? '' : 's'}{s.topics ? `, ${s.topics} topic${s.topics === 1 ? '' : 's'}` : ''}.</p>}
          </div>
          <div className="adm-card" style={{ marginTop: 12 }}>
            <label className="form-label" htmlFor="dg-intro">Your note at the top <span className="adm-opt">(optional)</span></label>
            <textarea id="dg-intro" className="form-textarea" style={{ minHeight: 110, marginTop: 6 }} value={intro} onChange={e => setIntro(e.target.value)} placeholder="A line or two from you. Leave empty to skip." />
            <button className="adm-btn sm" style={{ marginTop: 10 }} onClick={() => refresh()} disabled={loading}>{loading ? 'Building…' : 'Update preview'}</button>
          </div>
          <div className="adm-card" style={{ marginTop: 12 }}>
            <label className="form-label" htmlFor="dg-test">Send a test to</label>
            <input id="dg-test" className="form-input" style={{ marginTop: 6 }} value={testTo} onChange={e => setTestTo(e.target.value)} />
            <button className="adm-btn sm" style={{ marginTop: 10 }} onClick={sendTest} disabled={!!busy}>{busy === 'test' ? 'Sending…' : 'Send test'}</button>
          </div>
          <div className="adm-card alert" style={{ marginTop: 12 }}>
            {!confirming ? (
              <button className="adm-btn primary" style={{ width: '100%' }} onClick={() => setConfirming(true)} disabled={!preview || !!busy}>Send to {counts?.access || ''} members</button>
            ) : (
              <>
                <p style={{ color: 'var(--text)' }}>This emails {counts?.access || 'every'} members from hello@theradpad.org right now. It can’t be unsent.</p>
                <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
                  <button className="adm-btn primary" onClick={sendAll} disabled={!!busy}>{busy === 'send' ? 'Sending…' : 'Yes, send it'}</button>
                  <button className="adm-btn" onClick={() => setConfirming(false)} disabled={!!busy}>Cancel</button>
                </div>
              </>
            )}
          </div>
        </div>
        <div className="adm-digest-preview">
          {preview && <div className="adm-mail-subject">{preview.subject}</div>}
          {preview ? <iframe title="Weekly email preview" srcDoc={preview.html} sandbox="" /> : <div className="adm-loading">Building the preview…</div>}
        </div>
      </div>
    </>
  )
}

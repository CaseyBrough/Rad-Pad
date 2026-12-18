import { useState, useEffect } from 'react'
import { adminDb as supabase, getAdminKey } from './adminDb'
import { useAdmin } from './AdminContext'
import { PageHeader } from './ui'
import { PADDIES, paddyById, certificateFilename } from '../../lib/paddies'
import { drawCertificate } from '../../lib/paddyCertificate'

// Admin > The Paddies: send one winner their award. Pick the award, pick the
// member (or type a name and email), check the email and the certificate it
// attaches, then send. One winner per send; a tie is two sends.

const SENT_KEY = 'radpad:paddiesSent'
const readSent = () => { try { return JSON.parse(window.localStorage.getItem(SENT_KEY) || '[]') } catch { return [] } }

async function post(body) {
  const r = await fetch('/api/send-paddy', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ k: getAdminKey(), ...body }) })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(j.message || (j.error === 'not-configured' ? 'Email sending isn’t set up on this deployment.' : j.error === 'bad-key' ? 'Your passphrase didn’t work. Lock and unlock the tab.' : j.error || `error ${r.status}`))
  return j
}

export default function PaddiesSection() {
  const { toast } = useAdmin()
  const [people, setPeople] = useState([])
  const [awardId, setAwardId] = useState(PADDIES[0].id)
  const [name, setName] = useState('')
  const [to, setTo] = useState('')
  const [detail, setDetail] = useState(PADDIES[0].detail)
  const [note, setNote] = useState('')
  const [preview, setPreview] = useState(null)
  const [cert, setCert] = useState('')
  const [busy, setBusy] = useState(null)
  const [confirming, setConfirming] = useState(false)
  const [sent, setSent] = useState([])
  const award = paddyById(awardId)

  useEffect(() => {
    setSent(readSent())
    supabase.from('authorized_emails').select('*').order('name').then(({ data }) => setPeople((data || []).filter(r => r.email)))
  }, [])

  const pickAward = id => { setAwardId(id); setDetail(paddyById(id).detail); setPreview(null); setCert(''); setConfirming(false) }
  const pickPerson = value => {
    setName(value); setPreview(null); setCert(''); setConfirming(false)
    const hit = people.find(p => (p.name || '').toLowerCase() === value.trim().toLowerCase())
    if (hit) setTo(hit.email)
  }

  async function build() {
    if (!name.trim()) { toast('Add the winner’s name first.', { type: 'error' }); return }
    setBusy('preview'); setConfirming(false)
    try {
      const [mail, img] = await Promise.all([post({ preview: true, awardId, name, detail, note }), drawCertificate({ name: name.trim(), award, detail: detail.trim() })])
      setPreview(mail); setCert(img)
    } catch (e) { toast(`Couldn’t build the preview: ${e.message}`, { type: 'error', duration: 7000 }) }
    setBusy(null)
  }

  async function send() {
    setBusy('send')
    try {
      await post({ to, awardId, name, detail, note, certificate: cert })
      const next = [{ award: award.name, name: name.trim(), to: to.trim(), at: new Date().toISOString() }, ...readSent()].slice(0, 50)
      window.localStorage.setItem(SENT_KEY, JSON.stringify(next)); setSent(next)
      toast(`Paddy sent to ${name.trim()}`)
      setName(''); setTo(''); setNote(''); setPreview(null); setCert(''); setConfirming(false)
    } catch (e) { toast(`Not sent: ${e.message}`, { type: 'error', duration: 9000 }) }
    setBusy(null)
  }

  const already = sent.find(s => s.award === award.name && s.to.toLowerCase() === to.trim().toLowerCase())

  return (
    <div>
      <PageHeader title="The Paddies" sub="Email a winner their Paddy, with their certificate attached. One winner per send; a tie is two sends." />
      <div className="adm-card">
        <label className="form-label" htmlFor="pd-award">Award</label>
        <select id="pd-award" className="form-select" style={{ marginTop: 6 }} value={awardId} onChange={e => pickAward(e.target.value)}>
          <optgroup label="Decided by the data">{PADDIES.filter(p => p.kind === 'data').map(p => <option key={p.id} value={p.id}>{p.no} · {p.name}{p.winner ? ` (${p.winner})` : ''}</option>)}</optgroup>
          <optgroup label="Voted live on the call">{PADDIES.filter(p => p.kind === 'vote').map(p => <option key={p.id} value={p.id}>{p.no} · {p.name}</option>)}</optgroup>
        </select>
        <p className="adm-notes-sub" style={{ marginTop: 6 }}>{award.reason}</p>

        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginTop: 12 }}>
          <div style={{ flex: '1 1 220px' }}>
            <label className="form-label" htmlFor="pd-name">Winner’s name</label>
            <input id="pd-name" className="form-input" style={{ marginTop: 6 }} list="pd-people" value={name} maxLength={80} placeholder={award.winner || 'Start typing a member'} onChange={e => pickPerson(e.target.value)} />
            <datalist id="pd-people">{people.filter(p => p.name).map(p => <option key={p.email} value={p.name} />)}</datalist>
          </div>
          <div style={{ flex: '1 1 220px' }}>
            <label className="form-label" htmlFor="pd-to">Their email</label>
            <input id="pd-to" className="form-input" style={{ marginTop: 6 }} type="email" value={to} maxLength={200} onChange={e => { setTo(e.target.value); setConfirming(false) }} />
          </div>
        </div>

        <label className="form-label" htmlFor="pd-detail" style={{ marginTop: 12, display: 'block' }}>Detail line <span className="adm-opt">(the stat under the award)</span></label>
        <input id="pd-detail" className="form-input" style={{ marginTop: 6 }} value={detail} maxLength={120} onChange={e => { setDetail(e.target.value); setPreview(null); setCert('') }} />

        <label className="form-label" htmlFor="pd-note" style={{ marginTop: 12, display: 'block' }}>A word from the committee <span className="adm-opt">(optional)</span></label>
        <textarea id="pd-note" className="form-textarea" style={{ minHeight: 80, marginTop: 6 }} value={note} maxLength={1500} onChange={e => { setNote(e.target.value); setPreview(null) }} placeholder="A line just for them. Leave empty to skip." />

        <button className="adm-btn sm primary" style={{ marginTop: 12 }} onClick={build} disabled={!!busy}>{busy === 'preview' ? 'Building…' : 'Preview email and certificate'}</button>
      </div>

      {preview && cert && (
        <div className="adm-card" style={{ marginTop: 12 }}>
          <div className="form-label">Subject: {preview.subject}</div>
          <iframe title="Paddy email preview" sandbox="" srcDoc={preview.html} style={{ width: '100%', height: 720, marginTop: 8, border: '1px solid var(--border)', borderRadius: 10, background: '#0D0A0E' }} />
          <div className="form-label" style={{ marginTop: 12 }}>Attached: {certificateFilename(name.trim(), award)}</div>
          <img src={cert} alt={`Certificate for ${name.trim()}`} style={{ width: '100%', marginTop: 8, borderRadius: 10 }} />
          {already && <p className="adm-notes-sub" style={{ marginTop: 10, color: 'var(--danger, #ff6b6b)' }}>You already sent this award to {already.to} on {new Date(already.at).toLocaleString()}.</p>}
          {!confirming
            ? <button className="adm-btn" style={{ marginTop: 12 }} onClick={() => setConfirming(true)} disabled={!!busy || !to.trim()}>Send to {to.trim() || '…'}</button>
            : (
              <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
                <button className="adm-btn primary" onClick={send} disabled={!!busy}>{busy === 'send' ? 'Sending…' : `Yes, send ${name.trim().split(/\s+/)[0]} their Paddy`}</button>
                <button className="adm-btn" onClick={() => setConfirming(false)} disabled={!!busy}>Cancel</button>
              </div>
            )}
        </div>
      )}

      {sent.length > 0 && (
        <div className="adm-card" style={{ marginTop: 12 }}>
          <div className="form-label">Sent from this browser</div>
          {sent.map(s => <p key={s.at} className="adm-notes-sub" style={{ margin: '6px 0 0' }}>{s.name} ({s.to}): {s.award}</p>)}
        </div>
      )}
    </div>
  )
}

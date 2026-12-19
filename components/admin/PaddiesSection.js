import { useState, useEffect } from 'react'
import { adminDb as supabase, getAdminKey } from './adminDb'
import { useAdmin } from './AdminContext'
import { PageHeader } from './ui'
import { PADDIES, WINNER_SENDS, paddyById, certificateFilename } from '../../lib/paddies'
import { drawCertificate } from '../../lib/paddyCertificate'

// Admin > The Paddies: email each winner their Paddy. The winners from the call
// are listed up top; pick one to load them, check the email and the
// certificates it attaches, then send. Someone who won two gets one email with
// both awards and both certificates.

const SENT_KEY = 'radpad:paddiesSent'
const MAX_AWARDS = 3
const readSent = () => { try { return JSON.parse(window.localStorage.getItem(SENT_KEY) || '[]') } catch { return [] } }
const pickFor = id => ({ awardId: id, detail: paddyById(id).detail })

async function post(body) {
  const r = await fetch('/api/send-paddy', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ k: getAdminKey(), ...body }) })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(j.message || (j.error === 'not-configured' ? 'Email sending isn’t set up on this deployment.' : j.error === 'bad-key' ? 'Your passphrase didn’t work. Lock and unlock the tab.' : j.error || `error ${r.status}`))
  return j
}

export default function PaddiesSection() {
  const { toast } = useAdmin()
  const [people, setPeople] = useState([])
  const [awards, setAwards] = useState([pickFor(PADDIES[0].id)])
  const [name, setName] = useState('')
  const [to, setTo] = useState('')
  const [note, setNote] = useState('')
  const [preview, setPreview] = useState(null)
  const [certs, setCerts] = useState([])
  const [busy, setBusy] = useState(null)
  const [confirming, setConfirming] = useState(false)
  const [sent, setSent] = useState([])
  const [showWinners, setShowWinners] = useState(false)

  useEffect(() => {
    setSent(readSent())
    supabase.from('authorized_emails').select('*').order('name').then(({ data }) => setPeople((data || []).filter(r => r.email)))
  }, [])

  const emailFor = n => people.find(p => (p.name || '').trim().toLowerCase() === String(n).trim().toLowerCase())?.email || ''
  const stale = () => { setPreview(null); setCerts([]); setConfirming(false) }
  const sentTo = (n, ids) => sent.find(s => s.name.toLowerCase() === n.toLowerCase() && [...ids].sort().join('+') === (s.ids || []).slice().sort().join('+'))

  const loadWinner = w => {
    setName(w.name); setTo(emailFor(w.name)); setNote(''); setAwards(w.awards.map(pickFor)); stale()
    window.scrollTo({ top: document.getElementById('pd-form')?.offsetTop || 0, behavior: 'smooth' })
  }
  const setAward = (i, patch) => { setAwards(a => a.map((x, j) => (j === i ? { ...x, ...patch } : x))); stale() }
  const changeAward = (i, id) => setAward(i, pickFor(id))
  const addAward = () => { const used = awards.map(a => a.awardId); const next = PADDIES.find(p => !used.includes(p.id)); if (next) { setAwards(a => [...a, pickFor(next.id)]); stale() } }
  const removeAward = i => { setAwards(a => a.filter((_, j) => j !== i)); stale() }

  const sentCount = WINNER_SENDS.filter(w => sentTo(w.name, w.awards)).length
  const allSent = sentCount === WINNER_SENDS.length
  const winnersOpen = !allSent || showWinners

  const dupes = new Set(awards.map(a => a.awardId)).size !== awards.length

  async function build() {
    if (!name.trim()) { toast('Add the winner’s name first.', { type: 'error' }); return }
    if (dupes) { toast('The same award is in there twice.', { type: 'error' }); return }
    setBusy('preview'); setConfirming(false)
    try {
      const [mail, ...imgs] = await Promise.all([
        post({ preview: true, name, note, awards: awards.map(({ awardId, detail }) => ({ awardId, detail })) }),
        ...awards.map(a => drawCertificate({ name: name.trim(), award: paddyById(a.awardId), detail: a.detail.trim() })),
      ])
      setPreview(mail); setCerts(imgs)
    } catch (e) { toast(`Couldn’t build the preview: ${e.message}`, { type: 'error', duration: 7000 }) }
    setBusy(null)
  }

  async function send() {
    setBusy('send')
    try {
      await post({ to, name, note, awards: awards.map((a, i) => ({ awardId: a.awardId, detail: a.detail, certificate: certs[i] })) })
      const entry = { name: name.trim(), to: to.trim(), ids: awards.map(a => a.awardId), award: awards.map(a => paddyById(a.awardId).name).join(' + '), at: new Date().toISOString() }
      const next = [entry, ...readSent()].slice(0, 50)
      window.localStorage.setItem(SENT_KEY, JSON.stringify(next)); setSent(next)
      toast(`Paddy sent to ${name.trim()}`)
      setName(''); setTo(''); setNote(''); stale()
    } catch (e) { toast(`Not sent: ${e.message}`, { type: 'error', duration: 9000 }) }
    setBusy(null)
  }

  const already = sentTo(name.trim(), awards.map(a => a.awardId))

  return (
    <div>
      <PageHeader title="The Paddies" sub="Email each winner their Paddy, certificate attached. Won two? One email with both." />

      <div className="adm-card">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', marginBottom: 10 }}>
          <div className="form-label" style={{ margin: 0 }}>Winners from the call</div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span className={`adm-badge${allSent ? '' : ' quiet'}`}>{allSent ? `All ${WINNER_SENDS.length} sent` : `${sentCount} of ${WINNER_SENDS.length} sent`}</span>
            {allSent && <button className="adm-btn sm" onClick={() => setShowWinners(v => !v)}>{showWinners ? 'Hide' : 'Show'}</button>}
          </div>
        </div>
        {winnersOpen && WINNER_SENDS.map(w => {
          const done = sentTo(w.name, w.awards)
          const email = emailFor(w.name)
          return (
            <div key={w.name} style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', padding: '12px 0', marginTop: 0, borderTop: '1px solid var(--border)' }}>
              <div style={{ flex: '1 1 260px' }}>
                <b>{w.name}</b>{w.awards.length > 1 && <span className="adm-opt"> · {w.awards.length} awards</span>}
                <div className="adm-notes-sub" style={{ margin: 0 }}>{w.awards.map(id => paddyById(id).name).join(' + ')}</div>
                <div className="adm-notes-sub" style={{ margin: 0 }}>{email || 'No login email found: type it in'}</div>
              </div>
              {done ? <span className="adm-badge quiet">Sent {new Date(done.at).toLocaleDateString()}</span> : <button className="adm-btn sm" onClick={() => loadWinner(w)}>Load</button>}
            </div>
          )
        })}
      </div>

      <div className="adm-card" id="pd-form" style={{ marginTop: 12 }}>
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
          <div style={{ flex: '1 1 220px' }}>
            <label className="form-label" htmlFor="pd-name">Winner’s name</label>
            <input id="pd-name" className="form-input" style={{ marginTop: 6 }} list="pd-people" value={name} maxLength={80} onChange={e => { setName(e.target.value); const em = emailFor(e.target.value); if (em) setTo(em); stale() }} />
            <datalist id="pd-people">{people.filter(p => p.name).map(p => <option key={p.email} value={p.name} />)}</datalist>
          </div>
          <div style={{ flex: '1 1 220px' }}>
            <label className="form-label" htmlFor="pd-to">Their email</label>
            <input id="pd-to" className="form-input" style={{ marginTop: 6 }} type="email" value={to} maxLength={200} onChange={e => { setTo(e.target.value); setConfirming(false) }} />
          </div>
        </div>

        {awards.map((a, i) => (
          <div key={i} style={{ marginTop: 14, paddingTop: 12, borderTop: '1px solid var(--border)' }}>
            <label className="form-label" htmlFor={`pd-award-${i}`}>{i ? `Award ${i + 1}` : 'Award'}</label>
            <div style={{ display: 'flex', gap: 8, marginTop: 6 }}>
              <select id={`pd-award-${i}`} className="form-select" style={{ flex: 1 }} value={a.awardId} onChange={e => changeAward(i, e.target.value)}>
                <optgroup label="Decided by the data">{PADDIES.filter(p => p.kind === 'data').map(p => <option key={p.id} value={p.id}>{p.no} · {p.name}</option>)}</optgroup>
                <optgroup label="Voted live on the call">{PADDIES.filter(p => p.kind === 'vote').map(p => <option key={p.id} value={p.id}>{p.no} · {p.name}</option>)}</optgroup>
              </select>
              {awards.length > 1 && <button type="button" className="adm-btn sm" onClick={() => removeAward(i)}>Remove</button>}
            </div>
            <p className="adm-notes-sub" style={{ marginTop: 6 }}>{paddyById(a.awardId).reason}</p>
            <label className="form-label" htmlFor={`pd-detail-${i}`}>Detail line <span className="adm-opt">(the stat under the award)</span></label>
            <input id={`pd-detail-${i}`} className="form-input" style={{ marginTop: 6 }} value={a.detail} maxLength={120} onChange={e => setAward(i, { detail: e.target.value })} />
          </div>
        ))}
        {awards.length < MAX_AWARDS && <button type="button" className="adm-btn sm" style={{ marginTop: 10 }} onClick={addAward}>Add another award for this person</button>}

        <label className="form-label" htmlFor="pd-note" style={{ marginTop: 14, display: 'block' }}>A word from the committee <span className="adm-opt">(optional)</span></label>
        <textarea id="pd-note" className="form-textarea" style={{ minHeight: 80, marginTop: 6 }} value={note} maxLength={1500} onChange={e => { setNote(e.target.value); setPreview(null) }} placeholder="A line just for them. Leave empty to skip." />

        <button className="adm-btn sm primary" style={{ marginTop: 12, display: 'block' }} onClick={build} disabled={!!busy || dupes}>{busy === 'preview' ? 'Building…' : 'Preview email and certificate'}</button>
      </div>

      {preview && certs.length === awards.length && (
        <div className="adm-card" style={{ marginTop: 12 }}>
          <div className="form-label">Subject: {preview.subject}</div>
          <iframe title="Paddy email preview" sandbox="" srcDoc={preview.html} style={{ width: '100%', height: 720, marginTop: 8, border: '1px solid var(--border)', borderRadius: 10, background: '#0D0A0E' }} />
          {certs.map((c, i) => (
            <div key={i}>
              <div className="form-label" style={{ marginTop: 12 }}>Attached: {certificateFilename(name.trim(), paddyById(awards[i].awardId))}</div>
              <img src={c} alt={`Certificate for ${name.trim()}`} style={{ width: '100%', marginTop: 8, borderRadius: 10 }} />
            </div>
          ))}
          {already && <p className="adm-notes-sub" style={{ marginTop: 10, color: 'var(--danger, #ff6b6b)' }}>You already sent this to {already.to} on {new Date(already.at).toLocaleString()}.</p>}
          {!confirming
            ? <button className="adm-btn" style={{ marginTop: 12 }} onClick={() => setConfirming(true)} disabled={!!busy || !to.trim()}>Send to {to.trim() || '…'}</button>
            : (
              <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
                <button className="adm-btn primary" onClick={send} disabled={!!busy}>{busy === 'send' ? 'Sending…' : `Yes, send ${name.trim().split(/\s+/)[0]} ${awards.length > 1 ? 'their Paddies' : 'their Paddy'}`}</button>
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

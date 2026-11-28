import { useState, useEffect } from 'react'
import { supabase } from '../../lib/supabase'
import { getAdminKey, setAdminKey, onAdminLocked } from './adminDb'

// The admin panel opens with the admin passphrase (the same one New
// Applications uses). It is remembered on this device until "Lock" is pressed,
// so this screen shows once per browser, not on every visit.
export default function AdminLock({ children }) {
  const [phase, setPhase] = useState('checking') // checking | locked | set | open
  const [key, setKey] = useState('')
  const [key2, setKey2] = useState('')
  const [busy, setBusy] = useState(false)
  const [formError, setFormError] = useState('')

  useEffect(() => {
    onAdminLocked(() => { setFormError('Please enter the passphrase again.'); setPhase('locked') })
    let live = true
    ;(async () => {
      const saved = getAdminKey()
      if (saved) {
        const { data: ok } = await supabase.rpc('admin_key_ok', { k: saved })
        if (!live) return
        if (ok) { setAdminKey(saved); setPhase('open'); return }
        setAdminKey('')
      }
      const { data: isSet, error } = await supabase.rpc('intake_key_is_set')
      if (!live) return
      setPhase(!error && isSet === false ? 'set' : 'locked')
    })()
    return () => { live = false; onAdminLocked(null) }
  }, [])

  async function unlock(e) {
    e.preventDefault()
    setFormError('')
    setBusy(true)
    const { data: ok, error } = await supabase.rpc('admin_key_ok', { k: key })
    setBusy(false)
    if (error) { setFormError(error.message); return }
    if (!ok) { setFormError('That passphrase isn’t right.'); return }
    setAdminKey(key); setKey(''); setPhase('open')
  }

  async function choose(e) {
    e.preventDefault()
    setFormError('')
    if (key.length < 8) { setFormError('Use at least 8 characters.'); return }
    if (key !== key2) { setFormError('The two passphrases don’t match.'); return }
    setBusy(true)
    const { error } = await supabase.rpc('intake_set_key', { new_key: key })
    setBusy(false)
    if (error) {
      if (error.message.includes('already-set')) { setFormError('A passphrase was already set. Enter it instead.'); setPhase('locked'); return }
      setFormError(error.message); return
    }
    setAdminKey(key); setKey(''); setKey2(''); setPhase('open')
  }

  if (phase === 'open') return children

  const setting = phase === 'set'
  return (
    <div className="adm adm-lock">
      <form className="adm-card adm-lock-card" onSubmit={setting ? choose : unlock}>
        <div className="adm-brand">The Rad Pad<small>Admin</small></div>
        {phase === 'checking' ? <p style={{ marginTop: 24 }}>Checking…</p> : (
          <>
            <h2 style={{ marginTop: 24 }}>{setting ? 'Choose an admin passphrase' : 'Enter your passphrase'}</h2>
            <p>{setting ? 'It protects the admin panel, applications and call bookings. Keep it somewhere safe.' : 'The same one you use for New Applications. This device remembers it until you press Lock.'}</p>
            <div className="form-group" style={{ marginTop: 16 }}>
              <label className="form-label" htmlFor="adm-key">{setting ? 'New passphrase' : 'Passphrase'}</label>
              <input id="adm-key" className="form-input" type="password" autoComplete={setting ? 'new-password' : 'current-password'} value={key} onChange={e => setKey(e.target.value)} autoFocus />
            </div>
            {setting && (
              <div className="form-group" style={{ marginTop: 12 }}>
                <label className="form-label" htmlFor="adm-key2">Type it again</label>
                <input id="adm-key2" className="form-input" type="password" autoComplete="new-password" value={key2} onChange={e => setKey2(e.target.value)} />
              </div>
            )}
            {formError && <p style={{ color: 'var(--pink)', marginTop: 12 }}>{formError}</p>}
            <button type="submit" className="adm-btn primary" style={{ marginTop: 16, width: '100%' }} disabled={busy || !key || (setting && !key2)}>
              {busy ? 'Checking…' : setting ? 'Save passphrase' : 'Unlock'}
            </button>
          </>
        )}
      </form>
    </div>
  )
}

export function lockAdmin() {
  setAdminKey('')
  window.location.reload()
}

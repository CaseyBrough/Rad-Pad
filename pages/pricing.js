import { useState, useEffect, useCallback } from 'react'
import Layout from '../components/Layout'
import { toast } from '../components/Toaster'
import { supabase } from '../lib/supabase'

const SERVICES = ['Brand film', 'Commercial / ad', 'Corporate interview video', 'Event coverage', 'Social content package', 'Testimonial video', 'Documentary', 'Wedding film', 'Real estate video', 'Podcast production', 'Shooter day rate', 'Editor day rate', 'Photo shoot', 'Monthly content retainer']
const UNITS = [{ id: 'project', label: 'per project' }, { id: 'day', label: 'per day' }, { id: 'month', label: 'per month' }]
const defaultUnit = s => (/day rate/i.test(s) ? 'day' : /retainer/i.test(s) ? 'month' : 'project')
const usd = n => `$${Math.round(Number(n)).toLocaleString('en-US')}`

export default function Pricing() {
  const [data, setData] = useState(null)
  const [form, setForm] = useState({ service: SERVICES[0], unit: 'project', amount: '', region: '' })
  const [saving, setSaving] = useState(false)

  const load = useCallback(async () => { const { data: d } = await supabase.rpc('price_summary'); setData(d || { total: 0, rows: [], mine: [] }) }, [])
  useEffect(() => { load() }, [load])

  async function submit(e) {
    e.preventDefault()
    const amount = Number(String(form.amount).replace(/[^0-9.]/g, ''))
    if (!amount || amount <= 0) { toast('Enter a dollar amount.', { type: 'error' }); return }
    setSaving(true)
    const { error } = await supabase.rpc('price_submit', { p_service: form.service, p_unit: form.unit, p_amount: amount, p_region: form.region })
    setSaving(false)
    if (error) { toast('Couldn’t save that. Try again.', { type: 'error' }); return }
    toast('Added. Thanks for sharing.'); setForm(f => ({ ...f, amount: '' })); load()
  }
  async function remove(id) { await supabase.rpc('price_remove', { p_id: id }); load() }

  const rows = data?.rows || []
  const shown = rows.filter(r => r.p50 != null)
  const waiting = rows.filter(r => r.p50 == null)
  const max = Math.max(1, ...shown.map(r => Number(r.p75)))

  return (
    <Layout>
      <div className="section-label">Community</div>
      <div className="section-title">What Members Charge</div>
      <p className="section-desc">Real prices from members, shared anonymously. A range appears once 3 or more members report the same service, so no one’s number can be picked out.</p>

      <div className="pr-layout">
        <form className="pr-form card" onSubmit={submit} style={{ cursor: 'default' }}>
          <div className="pr-form-title">Add your numbers</div>
          <p className="pr-note">Anonymous. Use a typical recent project, not your best one. You can update or remove it any time.</p>
          <label className="form-label">Service</label>
          <select className="form-select" value={form.service} onChange={e => setForm(f => ({ ...f, service: e.target.value, unit: defaultUnit(e.target.value) }))}>
            {SERVICES.map(s => <option key={s}>{s}</option>)}
          </select>
          <div className="pr-two">
            <div>
              <label className="form-label">Price (USD)</label>
              <input className="form-input" inputMode="decimal" value={form.amount} onChange={e => setForm(f => ({ ...f, amount: e.target.value }))} placeholder="e.g. 6500" />
            </div>
            <div>
              <label className="form-label">Per</label>
              <select className="form-select" value={form.unit} onChange={e => setForm(f => ({ ...f, unit: e.target.value }))}>
                {UNITS.map(u => <option key={u.id} value={u.id}>{u.label}</option>)}
              </select>
            </div>
          </div>
          <label className="form-label">Your market <span style={{ textTransform: 'none', letterSpacing: 0 }}>(optional)</span></label>
          <input className="form-input" value={form.region} onChange={e => setForm(f => ({ ...f, region: e.target.value }))} placeholder="e.g. Texas, or Mid-size US city" maxLength={60} />
          <button type="submit" className="btn-join" style={{ marginTop: 14, width: '100%' }} disabled={saving}>{saving ? 'Saving…' : 'Add anonymously'}</button>
          {data?.mine?.length > 0 && (
            <div className="pr-mine">
              <div className="form-label" style={{ marginTop: 18 }}>Your numbers (only you see these)</div>
              {data.mine.map(m => (
                <div key={m.id} className="pr-mine-row"><span>{m.service}</span><b>{usd(m.amount)} / {m.unit}</b><button type="button" className="cs-remove" onClick={() => remove(m.id)} aria-label="Remove">×</button></div>
              ))}
            </div>
          )}
        </form>

        <div className="pr-results">
          <div className="pr-total">{data ? `${data.total} ${data.total === 1 ? 'member has' : 'members have'} shared prices` : ' '}</div>
          {data && shown.length === 0 && <div className="gig-empty"><b>No ranges yet.</b><span>Each service needs 3 members before its range shows. Add yours to get it started.</span></div>}
          {shown.map(r => (
            <div key={`${r.service}-${r.unit}`} className="pr-row">
              <div className="pr-row-head"><b>{r.service}</b><span>{r.n} members · per {r.unit}</span></div>
              <div className="pr-bar" aria-label={`Middle half ${usd(r.p25)} to ${usd(r.p75)}, typical ${usd(r.p50)}`}>
                <span className="pr-band" style={{ left: `${(r.p25 / max) * 100}%`, width: `${Math.max(1, ((r.p75 - r.p25) / max) * 100)}%` }} />
                <span className="pr-mid" style={{ left: `${(r.p50 / max) * 100}%` }} />
              </div>
              <div className="pr-nums"><b>Typical {usd(r.p50)}</b><span>Middle half {usd(r.p25)} – {usd(r.p75)}</span></div>
            </div>
          ))}
          {waiting.length > 0 && (
            <p className="pr-waiting">Waiting for more answers: {waiting.map(r => `${r.service} (${r.n}/3)`).join(', ')}.</p>
          )}
          {shown.length > 0 && <p className="pr-waiting">Bars start at $0 so services compare at a glance. The band is the middle half of answers; the pink line is the typical (median) price.</p>}
        </div>
      </div>
    </Layout>
  )
}

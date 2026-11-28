import { useState, useEffect, useCallback } from 'react'
import Layout from '../components/Layout'
import SidePanel from '../components/SidePanel'
import { toast } from '../components/Toaster'
import { supabase } from '../lib/supabase'
import { memberAuthHeader } from '../lib/memberAuth'

const KINDS = [
  { id: 'need', label: 'Need help', blurb: 'Overflow work, a second shooter, an editor, crew for a date.' },
  { id: 'offer', label: 'Available', blurb: 'You have open dates or capacity to take work.' },
  { id: 'referral', label: 'Referral', blurb: 'A lead that isn’t a fit for you but is for someone here.' },
]
const KIND_LABEL = Object.fromEntries(KINDS.map(k => [k.id, k.label]))
const initials = n => String(n || '?').trim().split(/\s+/).map(p => p[0]).slice(0, 2).join('').toUpperCase()
const ago = iso => { const d = Math.floor((Date.now() - new Date(iso).getTime()) / 864e5); return d <= 0 ? 'today' : d === 1 ? 'yesterday' : `${d} days ago` }
const BLANK = { kind: 'need', title: '', details: '', location: '', budget: '', when_text: '' }

export default function Gigs() {
  const [gigs, setGigs] = useState(null)
  const [filter, setFilter] = useState('all')
  const [q, setQ] = useState('')
  const [form, setForm] = useState(null)
  const [saving, setSaving] = useState(false)
  const [contact, setContact] = useState(null) // { gig, note }

  const load = useCallback(async () => {
    const { data } = await supabase.rpc('gigs_list')
    setGigs(Array.isArray(data) ? data : [])
  }, [])
  useEffect(() => { load() }, [load])

  async function post() {
    setSaving(true)
    const f = form
    const { error } = await supabase.rpc('gig_add', { p_kind: f.kind, p_title: f.title, p_details: f.details, p_location: f.location, p_budget: f.budget, p_when: f.when_text })
    setSaving(false)
    if (error) { toast(String(error.message).includes('too-many') ? 'You’ve posted 5 times today. Try again tomorrow.' : 'Couldn’t post that. Check the title and try again.', { type: 'error' }); return }
    setForm(null); toast('Posted to the gig board'); load()
  }

  async function sendInterest() {
    setSaving(true)
    const r = await fetch('/api/gig-interest', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(await memberAuthHeader()) }, body: JSON.stringify({ gig_id: contact.gig.id, note: contact.note }) })
    const j = await r.json().catch(() => ({}))
    setSaving(false)
    if (!r.ok) { toast(j.error === 'already' ? 'You already reached out on this one.' : j.error === 'not-open' ? 'That post was just filled.' : 'Couldn’t send that. Try again.', { type: 'error' }); return }
    toast(`Sent. ${contact.gig.poster?.split(' ')[0] || 'They'} will reply to your email.`)
    setContact(null); load()
  }

  async function setStatus(g, status) { await supabase.rpc('gig_set_status', { p_gig: g.id, p_status: status }); load() }
  async function remove(g) { await supabase.rpc('gig_remove', { p_gig: g.id }); toast('Post removed'); load() }

  const list = (gigs || []).filter(g => (filter === 'all' || g.kind === filter) && (!q.trim() || `${g.title} ${g.details || ''} ${g.location || ''}`.toLowerCase().includes(q.trim().toLowerCase())))
  const open = list.filter(g => g.status === 'open')
  const filled = list.filter(g => g.status === 'filled')

  const card = g => (
    <article key={g.id} className={`gig-card${g.status === 'filled' ? ' filled' : ''}`}>
      <div className="gig-top">
        <span className={`gig-kind ${g.kind}`}>{KIND_LABEL[g.kind]}</span>
        {g.status === 'filled' && <span className="gig-kind filled">Filled</span>}
        <span className="gig-ago">{ago(g.created_at)}</span>
      </div>
      <h3 className="gig-title">{g.title}</h3>
      {g.details && <p className="gig-details">{g.details}</p>}
      <div className="gig-meta">
        {g.location && <span>📍 {g.location}</span>}
        {g.when_text && <span>🗓 {g.when_text}</span>}
        {g.budget && <span>💵 {g.budget}</span>}
      </div>
      <div className="gig-foot">
        <span className="gig-poster">{g.photo ? <img src={g.photo} alt="" /> : <i>{initials(g.poster)}</i>}{g.poster || 'A member'}</span>
        {g.mine ? (
          <span className="gig-own">
            {g.interested > 0 && <small>{g.interested} interested</small>}
            {g.status === 'open'
              ? <button type="button" className="cs-btn" onClick={() => setStatus(g, 'filled')}>Mark filled</button>
              : <button type="button" className="cs-btn" onClick={() => setStatus(g, 'open')}>Reopen</button>}
            <button type="button" className="cs-remove" onClick={() => remove(g)} aria-label="Remove post">×</button>
          </span>
        ) : g.status === 'open' ? (
          g.me_interested ? <span className="gig-sent">✓ You reached out</span>
            : <button type="button" className="btn-join" onClick={() => setContact({ gig: g, note: '' })}>I’m interested</button>
        ) : null}
      </div>
    </article>
  )

  return (
    <Layout>
      <div className="section-label">Community</div>
      <div className="section-title">Gig Board</div>
      <p className="section-desc">Overflow work, crew calls, open dates and referrals between members. Reaching out sends the poster an email; nobody’s address is shown here.</p>

      <div className="gig-bar">
        <div className="gig-filters">
          {[{ id: 'all', label: 'All' }, ...KINDS].map(k => (
            <button key={k.id} type="button" className={`gig-filter${filter === k.id ? ' on' : ''}`} onClick={() => setFilter(k.id)}>{k.label}</button>
          ))}
        </div>
        <input className="form-input gig-search" value={q} onChange={e => setQ(e.target.value)} placeholder="Search by city, skill, date…" aria-label="Search the gig board" />
        <button type="button" className="btn-join" onClick={() => setForm({ ...BLANK })}>Post a gig</button>
      </div>

      {gigs === null ? <div className="shimmer" style={{ height: 140, borderRadius: 12 }} /> : open.length === 0 && filled.length === 0 ? (
        <div className="gig-empty">
          <b>Nothing posted yet.</b>
          <span>Need a second shooter, an editor, or have open dates? Post it. It’s the fastest way to put this group to work.</span>
        </div>
      ) : (
        <>
          <div className="gig-grid">{open.map(card)}</div>
          {filled.length > 0 && <><div className="ev-group-label" style={{ marginTop: 28 }}>Recently filled</div><div className="gig-grid">{filled.map(card)}</div></>}
        </>
      )}

      {form && (
        <SidePanel title="Post to the gig board" onClose={() => setForm(null)} onSubmit={post} saving={saving} canSave={form.title.trim().length >= 3} submitLabel="Post it">
          <div className="form-group">
            <label className="form-label">What kind of post?</label>
            <div className="gig-kinds">
              {KINDS.map(k => (
                <button key={k.id} type="button" className={`gig-kind-pick${form.kind === k.id ? ' on' : ''}`} onClick={() => setForm(f => ({ ...f, kind: k.id }))}>
                  <b>{k.label}</b><small>{k.blurb}</small>
                </button>
              ))}
            </div>
          </div>
          {[
            ['title', 'Headline *', form.kind === 'offer' ? 'Open for shoots Dec 8–12 in Denver' : form.kind === 'referral' ? 'Wedding videographer needed, Charleston, June' : 'Second shooter for a 2-day conference, Austin'],
            ['location', 'Where', 'City, state or Remote'],
            ['when_text', 'When', 'Dates or timeframe'],
            ['budget', 'Budget or rate', 'e.g. $800/day, or open'],
          ].map(([k, label, ph]) => (
            <div className="form-group" key={k} style={{ marginTop: 12 }}>
              <label className="form-label">{label}</label>
              <input className="form-input" value={form[k]} onChange={e => setForm(f => ({ ...f, [k]: e.target.value }))} placeholder={ph} maxLength={k === 'title' ? 120 : 80} />
            </div>
          ))}
          <div className="form-group" style={{ marginTop: 12 }}>
            <label className="form-label">Details</label>
            <textarea className="form-textarea" value={form.details} onChange={e => setForm(f => ({ ...f, details: e.target.value }))} maxLength={2000} placeholder="Gear, deliverables, what a good fit looks like…" />
          </div>
        </SidePanel>
      )}

      {contact && (
        <SidePanel title="Reach out" onClose={() => setContact(null)} onSubmit={sendInterest} saving={saving} submitLabel="Send">
          <p className="panel-note">We’ll email <b>{contact.gig.poster || 'the poster'}</b> about <b>{contact.gig.title}</b> with your name and email, so they can reply to you directly.</p>
          <div className="form-group" style={{ marginTop: 12 }}>
            <label className="form-label">Add a note (optional)</label>
            <textarea className="form-textarea" value={contact.note} onChange={e => setContact(c => ({ ...c, note: e.target.value }))} maxLength={1000} placeholder="Your availability, gear, a link to your reel…" />
          </div>
        </SidePanel>
      )}
    </Layout>
  )
}

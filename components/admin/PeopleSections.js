import { useState, useEffect, useMemo, useCallback, useRef } from 'react'
import { adminDb as supabase, getAdminKey } from './adminDb'
import { useAdmin } from './AdminContext'
import { Icon, PageHeader, EmptyState, Loading, SearchBox, Field, SidePanel, matches, useNewShortcut } from './ui'
import { AREA_OPTIONS, describePlacement } from '../../lib/placement'
import RevokePanel from './RevokePanel'
import { hubInviteEmail } from '../../lib/emails/memberEmails'
import { Tile, countBy, placeGroup, NO_PLACE, initialsOf } from './Grid'

const SORTS = [
  { id: 'name', label: 'Sort: Name A–Z' },
  { id: 'place', label: 'Sort: Location A–Z' },
  { id: 'added', label: 'Sort: Recently added' },
]

// Shared shape for Members and Map Pins: approved rows only (pending ones live
// in Approvals), shown as one full-width block grid, sortable by name, place or
// date added, filterable by state / region, edited in a slide-over, removed with undo.
function ApprovedList({ table, title, subtitle, searchHint, fields, searchText, tile, noun, extra, intent, clearIntent }) {
  const { toast, refreshCounts, deleteWithUndo, isHidden } = useAdmin()
  const [items, setItems] = useState([])
  const [loading, setLoading] = useState(true)
  const [query, setQuery] = useState('')
  const [sortId, setSortId] = useState('name')
  const [place, setPlace] = useState('')
  const [panel, setPanel] = useState(null)
  const [saving, setSaving] = useState(false)

  const load = useCallback(async () => {
    const { data, error } = await supabase.from(table).select('*').eq('approved', true).order('created_at', { ascending: false })
    if (error) toast(`Couldn't load: ${error.message}`, { type: 'error', duration: 6000 })
    setItems(data || [])
    setLoading(false)
  }, [table, toast])

  useEffect(() => { load() }, [load])

  // Jump menu: open a specific row once the list has loaded.
  useEffect(() => {
    if (!intent?.editId || loading) return
    const hit = items.find(i => i.id === intent.editId)
    if (hit) setPanel({ form: { ...hit } })
    clearIntent?.()
  }, [intent, loading, items, clearIntent])

  const searchRef = useRef(null)
  useNewShortcut({ onNew: null, searchRef, disabled: !!panel })

  // Where each person is, worked out once per load ("Utah", "Ontario", "Europe"…).
  const withPlace = useMemo(() => items.map(i => ({ item: i, place: placeGroup(i.location, i.map_area) })), [items])
  const live = withPlace.filter(x => !isHidden(table, x.item.id))
  const placeOptions = useMemo(() => countBy(live, x => x.place, { last: NO_PLACE }), [live])

  // One flat grid: filtered by location and search, ordered by the chosen sort.
  const visible = useMemo(() => {
    const byName = (a, b) => String(a.item.name || '').localeCompare(String(b.item.name || ''))
    const rows = live
      .filter(x => !place || x.place === place)
      .filter(x => matches(query, ...searchText(x.item), x.place))
    if (sortId === 'added') return rows
    if (sortId === 'place') return [...rows].sort((a, b) => (a.place === NO_PLACE) - (b.place === NO_PLACE) || a.place.localeCompare(b.place) || byName(a, b))
    return [...rows].sort(byName)
  }, [live, place, query, sortId, searchText])

  const shown = visible.length

  async function save() {
    setSaving(true)
    const { id, created_at, ...rest } = panel.form
    const { error } = await supabase.from(table).update(rest).eq('id', id)
    setSaving(false)
    if (error) { toast(`Couldn't save: ${error.message}`, { type: 'error', duration: 6000 }); return }
    toast(`${noun} updated`)
    setPanel(null)
    load()
    refreshCounts()
  }

  const renderTile = ({ item, place: where }) => (
    <Tile key={item.id} {...tile(item, where)}
      onOpen={() => setPanel({ form: { ...item } })}
      deleteLabel="Remove"
      onDelete={() => deleteWithUndo({ table, id: item.id, label: item.name, onDone: load })} />
  )

  return (
    <>
      <PageHeader title={title} sub={subtitle} />
      {loading ? <Loading /> : live.length === 0 ? (
        <EmptyState title={`No ${title.toLowerCase()} yet`}>Approved submissions show up here.</EmptyState>
      ) : (
        <>
          <div className="adm-toolbar">
            <SearchBox ref={searchRef} value={query} onChange={setQuery} placeholder={searchHint} />
            <select className="adm-select" value={place} onChange={e => setPlace(e.target.value)} aria-label="Filter by location">
              <option value="">All locations ({live.length})</option>
              {placeOptions.map(o => <option key={o.value} value={o.value}>{o.label} ({o.count})</option>)}
            </select>
            <select className="adm-select" value={sortId} onChange={e => setSortId(e.target.value)} aria-label="Sort order">
              {SORTS.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}
            </select>
          </div>
          <div className="adm-count">{query.trim() || place ? `${shown} of ${live.length}` : live.length} {title.toLowerCase()} · click a card to edit</div>
          {shown === 0 ? <EmptyState title="No matches">Try a different search or location.</EmptyState> : (
            <div className="adm-grid people">{visible.map(renderTile)}</div>
          )}
        </>
      )}
      {panel && (
        <SidePanel title={`Edit ${noun.toLowerCase()}`} onClose={() => setPanel(null)} onSubmit={save} saving={saving} canSave={!!String(panel.form.name || '').trim()} submitLabel="Save changes"
          deleteLabel="Remove" onDelete={() => { const f = panel.form; setPanel(null); deleteWithUndo({ table, id: f.id, label: f.name, onDone: load }) }}>
          <div className="adm-form-grid">
            {fields.map(f => (
              <Field key={f.key} spec={f} form={panel.form} onChange={(k, v) => setPanel(p => ({ ...p, form: { ...p.form, [k]: v } }))} />
            ))}
          </div>
          {extra && extra(panel.form)}
        </SidePanel>
      )}
    </>
  )
}

const MEMBER_FIELDS = [
  { key: 'name', label: 'Name', required: true },
  { key: 'location', label: 'Location' },
  { key: 'specialty', label: 'Specialty', full: true },
  { key: 'bio', label: 'Bio', type: 'textarea', full: true },
  { key: 'website', label: 'Website', full: true },
  { key: 'linkedin', label: 'LinkedIn' },
  { key: 'instagram', label: 'Instagram' },
]

export function MembersSection({ intent, clearIntent }) {
  return (
    <ApprovedList intent={intent} clearIntent={clearIntent}
      table="members" noun="Member" title="Members"
      subtitle="Approved Directory profiles. New submissions wait in Approvals first."
      searchHint="Search members…"
      fields={MEMBER_FIELDS}
      searchText={m => [m.name, m.location, m.specialty, m.bio]}
      tile={m => ({
        className: 'person',
        media: m.photo_url ? <img className="adm-tile-photo" src={m.photo_url} alt="" loading="lazy" /> : <div className="adm-tile-photo ph" aria-hidden="true">{initialsOf(m.name)}</div>,
        title: m.name,
        meta: m.location || 'No location',
        chips: [m.specialty && { text: m.specialty }],
      })}
    />
  )
}

export function PinsSection({ intent, clearIntent }) {
  return (
    <ApprovedList intent={intent} clearIntent={clearIntent}
      table="map_pins" noun="Pin" title="Map Pins"
      subtitle="Everyone shown on the /map page. Separate from the Directory - editing a pin never touches a Directory profile."
      searchHint="Search pins…"
      fields={[
        { key: 'name', label: 'Name', required: true },
        { key: 'location', label: 'Location' },
        { key: 'map_area', label: 'Where it shows on the map', type: 'select', options: AREA_OPTIONS, full: true },
      ]}
      searchText={p => [p.name, p.location]}
      tile={(p, where) => {
        const d = describePlacement(p)
        return {
          className: 'pin',
          media: <div className={`adm-pin-mark${d.ok ? '' : ' warn'}`} aria-hidden="true"><Icon name="pin" size={16} /></div>,
          title: p.name,
          meta: p.location || 'No location',
          chips: [d.ok ? { text: where, tone: 'cyan' } : { text: 'Not placed', tone: 'pink' }],
        }
      }}
      extra={form => {
        const d = describePlacement(form)
        return (
          <div className={`adm-place-box ${d.ok ? 'ok' : 'warn'}`}>
            <b>{d.ok ? 'Will show as' : 'Not placed'}</b> {d.text}
            <p>Members outside North America can’t be pinned on this map, so they appear in a “Beyond North America” area next to it, grouped by where they are. Leave this on Automatic unless someone lands in the wrong spot.</p>
          </div>
        )
      }}
    />
  )
}

// ── LOGIN ACCESS ──────────────────────────────────────────────────────────

// Pull every email out of pasted text (a Slack export, a CSV, anything).
function parseBulkEmails(text) {
  const emailRe = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/
  const seen = new Set()
  const rows = []
  for (const line of text.split('\n').map(l => l.trim()).filter(Boolean)) {
    const match = line.match(emailRe)
    if (!match) continue
    const email = match[0].toLowerCase()
    if (seen.has(email)) continue
    seen.add(email)
    const rest = line.replace(match[0], '').replace(/["',]+/g, ' ').replace(/\s+/g, ' ').trim()
    rows.push({ email, name: rest || null })
  }
  return rows
}

// Per-person status for the Login Access list.
const DAY = 86400000
function ago(iso) {
  if (!iso) return ''
  const d = Math.floor((Date.now() - new Date(iso).getTime()) / DAY)
  if (d <= 0) return 'today'
  if (d === 1) return 'yesterday'
  if (d < 30) return `${d} days ago`
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}
const seenMs = r => (r.last_seen || r.last_sign_in ? new Date(r.last_seen || r.last_sign_in).getTime() : 0)

const ACCESS_FILTERS = [
  { id: 'all', label: 'Everyone', test: () => true },
  { id: 'never', label: 'Never signed in', test: r => !r.last_sign_in },
  { id: 'quiet', label: 'Not seen in 30 days', test: r => r.last_sign_in && Date.now() - seenMs(r) > 30 * DAY },
  { id: 'noprofile', label: 'No Directory profile', test: r => !r.profile },
  { id: 'nopin', label: 'Not on the map', test: r => !r.pin },
]

export function AccessSection({ intent, clearIntent }) {
  const { counts: siteCounts, toast, refreshCounts, deleteWithUndo, isHidden } = useAdmin()
  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(true)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState(() => (intent && ACCESS_FILTERS.some(f => f.id === intent.filter) ? intent.filter : 'all'))
  useEffect(() => { if (intent) clearIntent?.() }, [intent, clearIntent])
  const [selected, setSelected] = useState(() => new Set())
  const [inviting, setInviting] = useState(null) // { emails: [...] }
  const [sending, setSending] = useState(null) // { done, total }
  const [email, setEmail] = useState('')
  const [name, setName] = useState('')
  const [adding, setAdding] = useState(false)
  const [bulkText, setBulkText] = useState('')
  const [preview, setPreview] = useState(null)
  const [importing, setImporting] = useState(false)
  const [revoking, setRevoking] = useState(null)
  const [noting, setNoting] = useState(null) // { id, name, referred_by, admin_notes }
  const [savingNote, setSavingNote] = useState(false)

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('admin_member_activity', { k: getAdminKey() })
    if (error) toast(`Couldn't load: ${error.message}`, { type: 'error', duration: 6000 })
    setRows(Array.isArray(data) ? data : [])
    setLoading(false)
  }, [toast])

  useEffect(() => { load() }, [load])

  const live = rows.filter(r => !isHidden('authorized_emails', r.id))
  const counts = Object.fromEntries(ACCESS_FILTERS.map(f => [f.id, live.filter(f.test).length]))
  const active = ACCESS_FILTERS.find(f => f.id === filter)
  const visible = live.filter(active.test).filter(r => matches(query, r.name, r.email, r.referred_by, r.admin_notes, r.specialty))

  // Who brings in the most people (from "referred by" on approved applications or typed in Notes).
  const referrers = useMemo(() => {
    const m = new Map()
    live.forEach(r => {
      const who = String(r.referred_by || '').trim()
      if (!who) return
      const key = who.toLowerCase()
      const cur = m.get(key) || { name: who, n: 0, active: 0 }
      cur.n++
      if (r.last_sign_in) cur.active++
      m.set(key, cur)
    })
    return [...m.values()].sort((a, b) => b.n - a.n || a.name.localeCompare(b.name)).slice(0, 8)
  }, [live])

  async function saveNote() {
    setSavingNote(true)
    const { error } = await supabase.from('authorized_emails').update({ referred_by: noting.referred_by.trim() || null, admin_notes: noting.admin_notes.trim() || null }).eq('id', noting.id)
    setSavingNote(false)
    if (error) { toast(`Couldn't save: ${error.message}`, { type: 'error', duration: 6000 }); return }
    toast('Notes saved')
    setNoting(null); load()
  }
  const signedIn = live.length - counts.never

  const toggle = em => setSelected(s => { const n = new Set(s); n.has(em) ? n.delete(em) : n.add(em); return n })
  const allShownSelected = visible.length > 0 && visible.every(r => selected.has(r.email))
  const toggleAllShown = () => setSelected(s => {
    const n = new Set(s)
    if (allShownSelected) visible.forEach(r => n.delete(r.email)); else visible.forEach(r => n.add(r.email))
    return n
  })

  async function sendInvites() {
    const list = inviting.emails
    setSending({ done: 0, total: list.length })
    let done = 0
    for (let i = 0; i < list.length; i += 25) {
      const chunk = list.slice(i, i + 25)
      const r = await fetch('/api/send-invites', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ k: getAdminKey(), emails: chunk }) })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) {
        const why = j.error === 'not-configured' ? 'Email sending isn’t set up on this deployment.' : j.detail || j.error || `error ${r.status}`
        toast(`Sent ${done} of ${list.length}. Stopped: ${why}`, { type: 'error', duration: 9000 })
        setSending(null); setInviting(null); load(); return
      }
      done += j.sent || chunk.length
      setSending({ done, total: list.length })
    }
    toast(`Sent ${done} invite${done === 1 ? '' : 's'}`)
    setSending(null); setInviting(null); setSelected(new Set()); load()
  }

  async function addOne(ev) {
    ev.preventDefault()
    const clean = email.trim().toLowerCase()
    if (!clean) return
    setAdding(true)
    const { error } = await supabase.from('authorized_emails').upsert([{ email: clean, name: name.trim() || null }], { onConflict: 'email' })
    setAdding(false)
    if (error) { toast(`Couldn't add: ${error.message}`, { type: 'error', duration: 6000 }); return }
    setEmail(''); setName('')
    toast(`${clean} can now log in`)
    load(); refreshCounts()
  }

  async function runImport() {
    setImporting(true)
    const { error } = await supabase.from('authorized_emails').upsert(preview, { onConflict: 'email' })
    setImporting(false)
    if (error) { toast(`Import failed: ${error.message}`, { type: 'error', duration: 6000 }); return }
    toast(`Imported ${preview.length} email${preview.length === 1 ? '' : 's'}`)
    setBulkText(''); setPreview(null)
    load(); refreshCounts()
  }

  const invitePreview = hubInviteEmail({ first: 'Jamie', recordings: siteCounts?.recordings || null })

  return (
    <>
      <PageHeader title="Login Access" sub="Everyone allowed to sign in, whether they have, and a one-click invite for the ones who haven’t." />

      {!loading && live.length > 0 && (
        <div className="adm-kpis adm-access-kpis">
          <button className="adm-kpi" onClick={() => setFilter('all')}><span className="adm-kpi-label">On the list</span><b>{live.length}</b><span className="adm-kpi-sub">can sign in</span></button>
          <button className="adm-kpi" onClick={() => setFilter('all')}><span className="adm-kpi-label">Have signed in</span><b>{signedIn}</b><span className="adm-kpi-sub">{live.length ? Math.round((signedIn / live.length) * 100) : 0}% of the list</span></button>
          <button className="adm-kpi" onClick={() => setFilter('never')}><span className="adm-kpi-label">Never signed in</span><b>{counts.never}</b><span className="adm-kpi-sub">{live.filter(r => !r.last_sign_in && r.invite_count > 0).length} invited so far</span></button>
          <button className="adm-kpi" onClick={() => setFilter('noprofile')}><span className="adm-kpi-label">No profile</span><b>{counts.noprofile}</b><span className="adm-kpi-sub">{counts.nopin} not on the map</span></button>
        </div>
      )}

      {!loading && referrers.length > 0 && (
        <div className="adm-card" style={{ marginBottom: 14 }}>
          <h2>Top referrers</h2>
          <p>Who brought people in, and how many of them have signed in.</p>
          <div className="adm-referrers">
            {referrers.map(r => <span key={r.name}>{r.name}<b>{r.n}</b>{r.n > 0 && <small style={{ color: 'var(--muted)', marginLeft: 6 }}>{r.active} active</small>}</span>)}
          </div>
        </div>
      )}

      {loading ? <Loading /> : live.length === 0 ? (
        <EmptyState title="No one has access yet">Add an email below.</EmptyState>
      ) : (
        <div className="adm-section">
          <div className="adm-filters">
            {ACCESS_FILTERS.map(f => (
              <button key={f.id} className={`adm-filter${filter === f.id ? ' on' : ''}`} onClick={() => setFilter(f.id)}>{f.label}<b>{counts[f.id]}</b></button>
            ))}
          </div>
          <div className="adm-toolbar">
            <SearchBox value={query} onChange={setQuery} placeholder="Search by name or email…" />
            <button className="adm-btn" onClick={toggleAllShown}>{allShownSelected ? 'Clear selection' : `Select all ${visible.length}`}</button>
            <button className="adm-btn primary" disabled={selected.size === 0} onClick={() => setInviting({ emails: [...selected] })}>Invite selected ({selected.size})</button>
          </div>
          <div className="adm-count">{visible.length} of {live.length} · tick people to invite them, or use Invite on a row</div>
          {visible.length === 0 ? <EmptyState title="No one here">Try another filter or search.</EmptyState> : (
            <div className="adm-list">
              {visible.map(r => (
                <div key={r.id} className={`adm-row adm-access-row${selected.has(r.email) ? ' picked' : ''}`}>
                  <label className="adm-check" aria-label={`Select ${r.email}`}>
                    <input type="checkbox" checked={selected.has(r.email)} onChange={() => toggle(r.email)} />
                  </label>
                  <div className="adm-row-body">
                    <div className="adm-row-title">{r.name || r.email}</div>
                    <div className="adm-row-meta">{r.name ? r.email : ''}{r.name ? ' · ' : ''}added {ago(r.added)}</div>
                    <div className="adm-access-chips">
                      {r.last_sign_in
                        ? <span className="adm-chip cyan">Seen {ago(r.last_seen || r.last_sign_in)}</span>
                        : <span className="adm-chip pink">Never signed in</span>}
                      <span className={`adm-chip${r.profile === 'live' ? ' cyan' : ''}`}>{r.profile === 'live' ? 'Profile' : r.profile === 'pending' ? 'Profile pending' : 'No profile'}</span>
                      <span className={`adm-chip${r.pin === 'live' ? ' cyan' : ''}`}>{r.pin === 'live' ? 'On the map' : r.pin === 'pending' ? 'Pin pending' : 'No pin'}</span>
                      {r.specialty && <span className="adm-chip">{r.specialty}</span>}
                      {r.calls_watched > 0 && <span className="adm-chip cyan">{r.calls_watched} call{r.calls_watched === 1 ? '' : 's'} opened</span>}
                      {r.referred_by && <span className="adm-chip">Referred by {r.referred_by}</span>}
                      {r.invite_count > 0 && <span className="adm-chip">Invited {r.invite_count > 1 ? `${r.invite_count}x, last ` : ''}{ago(r.last_invited)}</span>}
                    </div>
                    {r.admin_notes && <div className="adm-row-note">{r.admin_notes}</div>}
                  </div>
                  <div className="adm-row-actions adm-access-actions">
                    <button className="adm-btn sm" onClick={() => setNoting({ id: r.id, name: r.name || r.email, referred_by: r.referred_by || '', admin_notes: r.admin_notes || '' })}>Notes</button>
                    <button className="adm-btn cyan sm" onClick={() => setInviting({ emails: [r.email] })}>{r.invite_count > 0 ? 'Invite again' : 'Invite'}</button>
                    <button className="adm-btn sm" onClick={() => setRevoking(r)}>Revoke…</button>
                    <button className="adm-btn danger sm" onClick={() => deleteWithUndo({ table: 'authorized_emails', id: r.id, label: r.email, onDone: load })}>Remove</button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <form className="adm-card" style={{ marginBottom: 14 }} onSubmit={addOne}>
        <h2>Add someone</h2>
        <div className="adm-form-grid" style={{ marginTop: 12 }}>
          <div className="form-group">
            <label className="form-label" htmlFor="acc-email">Email *</label>
            <input id="acc-email" className="form-input" type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="member@email.com" />
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="acc-name">Name <span className="adm-opt">(optional)</span></label>
            <input id="acc-name" className="form-input" value={name} onChange={e => setName(e.target.value)} placeholder="Jamie Smith" />
          </div>
        </div>
        <button type="submit" className="adm-btn primary" style={{ marginTop: 16 }} disabled={adding || !email.trim()}>{adding ? 'Adding…' : 'Add email'}</button>
      </form>

      <details className="adm-card adm-details" style={{ marginTop: 0, marginBottom: 32 }}>
        <summary>Bulk import from a list</summary>
        <p style={{ marginBottom: 12 }}>Paste a Slack member export (or any text with emails in it, one per line). Emails are pulled out automatically.</p>
        <textarea className="form-textarea" style={{ minHeight: 140 }} value={bulkText}
          onChange={e => { setBulkText(e.target.value); setPreview(null) }}
          placeholder={'Jamie Smith, jamie@email.com\nAlex Rivera, alex@email.com'} />
        {!preview ? (
          <button className="adm-btn cyan" style={{ marginTop: 12 }} disabled={!bulkText.trim()} onClick={() => setPreview(parseBulkEmails(bulkText))}>Preview import</button>
        ) : preview.length === 0 ? (
          <p style={{ marginTop: 12, color: 'var(--pink)' }}>No email addresses found in that text.</p>
        ) : (
          <>
            <p style={{ marginTop: 12, color: 'var(--cyan)' }}>Found {preview.length} email{preview.length === 1 ? '' : 's'}. Review, then confirm.</p>
            <div className="adm-preview">
              {preview.map(r => <div key={r.email}><span>{r.name || <em style={{ color: 'var(--muted)' }}>no name</em>}</span><code>{r.email}</code></div>)}
            </div>
            <div style={{ display: 'flex', gap: 10 }}>
              <button className="adm-btn primary" onClick={runImport} disabled={importing}>{importing ? 'Importing…' : `Import ${preview.length}`}</button>
              <button className="adm-btn" onClick={() => setPreview(null)}>Cancel</button>
            </div>
          </>
        )}
      </details>

      {noting && (
        <SidePanel title={`Notes · ${noting.name}`} onClose={() => setNoting(null)} onSubmit={saveNote} saving={savingNote} submitLabel="Save notes">
          <p className="adm-sub" style={{ marginTop: 0 }}>Only you see these. Members never do.</p>
          <div className="form-group" style={{ marginTop: 12 }}>
            <label className="form-label" htmlFor="note-ref">Referred by</label>
            <input id="note-ref" className="form-input" value={noting.referred_by} onChange={e => setNoting(n => ({ ...n, referred_by: e.target.value }))} placeholder="Who brought them in" />
          </div>
          <div className="form-group" style={{ marginTop: 12 }}>
            <label className="form-label" htmlFor="note-text">Notes</label>
            <textarea id="note-text" className="form-textarea" style={{ minHeight: 160 }} value={noting.admin_notes} onChange={e => setNoting(n => ({ ...n, admin_notes: e.target.value }))} placeholder="What they shoot, how they found us, what they want from the group…" />
          </div>
        </SidePanel>
      )}

      {revoking && <RevokePanel row={revoking} onClose={() => setRevoking(null)} onDone={load} />}

      {inviting && (
        <SidePanel
          title={`Invite ${inviting.emails.length} ${inviting.emails.length === 1 ? 'person' : 'people'}`}
          onClose={() => { if (!sending) setInviting(null) }}
          onSubmit={sendInvites}
          saving={!!sending}
          submitLabel={sending ? `Sending ${sending.done} of ${sending.total}…` : `Send ${inviting.emails.length} invite${inviting.emails.length === 1 ? '' : 's'}`}
        >
          <p className="adm-sub" style={{ marginTop: 0 }}>Each person gets this email from hello@theradpad.org, with their first name filled in. It links to the sign-in page.</p>
          <div className="adm-mail-preview">
            <div className="adm-mail-subject">{invitePreview.subject}</div>
            <pre>{invitePreview.text}</pre>
          </div>
          <div className="adm-place-box" style={{ marginTop: 16 }}>
            <b>Sign-in links</b> Each person who signs in gets a link from Supabase. If Supabase is still on its built-in sender, only 2 links go out per hour, so send invites in small groups until that is switched to Resend.
          </div>
          <div className="adm-preview" style={{ marginTop: 16 }}>
            {inviting.emails.map(em => <div key={em}><code>{em}</code></div>)}
          </div>
        </SidePanel>
      )}
    </>
  )
}

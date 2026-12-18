import { useState } from 'react'
import { useAdmin } from './AdminContext'
import { Icon } from './ui'
import AdminPalette from './AdminPalette'
import { lockAdmin } from './AdminLock'

// Sidebar structure. `badge` names a key in the live counts object.
export const NAV = [
  { items: [{ id: 'overview', label: 'Overview', icon: 'overview' }] },
  {
    label: 'Inbox',
    items: [
      { id: 'approvals', label: 'Approvals', icon: 'approvals', badge: 'pending' },
      { id: 'applications', label: 'New Applications', icon: 'userPlus' },
      { id: 'bookings', label: 'Call Bookings', icon: 'video', badge: 'bookingsPending' },
    ],
  },
  {
    label: 'Content',
    items: [
      { id: 'announcements', label: 'Announcements', icon: 'announce' },
      { id: 'digest', label: 'Member Email', icon: 'mail' },
      { id: 'paddies', label: 'The Paddies', icon: 'trophy' },
      { id: 'recordings', label: 'Recordings', icon: 'recording' },
      { id: 'resources', label: 'Resources', icon: 'resource' },
      { id: 'events', label: 'Events', icon: 'event' },
      { id: 'links', label: 'Links', icon: 'link' },
    ],
  },
  {
    label: 'People',
    items: [
      { id: 'members', label: 'Members', icon: 'member' },
      { id: 'pins', label: 'Map Pins', icon: 'pin' },
      { id: 'community', label: 'Community', icon: 'chat' },
      { id: 'access', label: 'Login Access', icon: 'key', quiet: 'access' },
    ],
  },
]

export default function AdminShell({ view, go, wide, children }) {
  const { counts } = useAdmin()
  const [open, setOpen] = useState(false)
  const pick = id => { setOpen(false); go(id) }

  return (
    <div className="adm">
      <div className="adm-top">
        <button className="adm-top-btn" onClick={() => setOpen(o => !o)} aria-label={open ? 'Close menu' : 'Open menu'} aria-expanded={open}>
          <Icon name={open ? 'close' : 'menu'} size={18} />
        </button>
        <span className="adm-top-title">The Rad Pad</span>
        {(counts?.pending || 0) + (counts?.bookingsPending || 0) > 0 && <span className="adm-badge" style={{ marginLeft: 'auto' }}>{(counts.pending || 0) + (counts.bookingsPending || 0)}</span>}
      </div>

      {open && <div className="adm-backdrop" onClick={() => setOpen(false)} />}

      <aside className={`adm-side${open ? ' open' : ''}`}>
        <div className="adm-brand">The Rad Pad<small>Admin</small></div>

        <nav aria-label="Admin sections">
          {NAV.map((group, gi) => (
            <div className="adm-nav-group" key={gi}>
              {group.label && <div className="adm-nav-label">{group.label}</div>}
              {group.items.map(item => {
                const n = item.badge ? counts?.[item.badge] : null
                const q = item.quiet ? counts?.[item.quiet] : null
                return (
                  <button key={item.id} className={`adm-nav-item${view === item.id ? ' active' : ''}`} onClick={() => pick(item.id)} aria-current={view === item.id ? 'page' : undefined}>
                    <Icon name={item.icon} />
                    {item.label}
                    {n > 0 && <span className="adm-badge">{n}</span>}
                    {q > 0 && <span className="adm-badge quiet">{q}</span>}
                  </button>
                )
              })}
            </div>
          ))}
        </nav>

        <div className="adm-side-foot">
          <a href="/" target="_blank" rel="noopener noreferrer">View the site ↗</a>
          <button className="adm-lock-btn" onClick={lockAdmin}>Lock admin on this device</button>
          <div className="adm-kbd-hint"><kbd>⌘</kbd><kbd>K</kbd> jump anywhere</div>
        </div>
      </aside>

      <AdminPalette nav={NAV} go={go} />

      <main className="adm-main">
        <div className={`adm-inner${wide ? ' wide' : ''}`}>{children}</div>
      </main>
    </div>
  )
}

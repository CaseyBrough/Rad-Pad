import { useState, useEffect } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/router'
import { supabase } from '../lib/supabase'
import { markExplicitLogout } from '../lib/gate'
import { useFlags } from '../lib/features'
import { NEW_SECTIONS, useNewCounts, markSeen } from '../lib/newSince'
import Toaster from './Toaster'
import CommandPalette from './CommandPalette'
import ReferPanel from './ReferPanel'
import { openReferPanel } from '../lib/referral'

// The sidebar. Recordings and Calendar are their own entries. People and
// Library are sections that open to show their pages (open by default when
// you're on one of them); those pages also get tabs across the top (SubTabs).
// Every page keeps its own URL.
const NAV = [
  { href: '/', label: 'Home', icon: <svg width="15" height="15" viewBox="0 0 16 16" fill="none"><path d="M2 6.5L8 2l6 4.5V14H10v-4H6v4H2V6.5z" stroke="currentColor" strokeWidth="1.3" fill="none"/></svg> },
  { href: '/recordings', label: 'Recordings', icon: <svg width="15" height="15" viewBox="0 0 16 16" fill="none"><circle cx="8" cy="8" r="6" stroke="currentColor" strokeWidth="1.3"/><path d="M6.5 5.5l4 2.5-4 2.5V5.5z" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round"/></svg> },
  { href: '/calendar', label: 'Calendar', icon: <svg width="15" height="15" viewBox="0 0 16 16" fill="none"><rect x="2" y="3" width="12" height="11" rx="1.5" stroke="currentColor" strokeWidth="1.3"/><path d="M5 2v2M11 2v2M2 7h12" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round"/></svg> },
  { href: '/the-pad', label: 'The Pad', icon: <svg width="15" height="15" viewBox="0 0 16 16" fill="none"><path d="M2 3h12M2 6h8M2 9h10M2 12h6" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round"/></svg> },
  { href: '/ask', label: 'Ask the Pad', icon: <svg width="15" height="15" viewBox="0 0 16 16" fill="none"><path d="M2.5 3.5h11v7h-6l-3 2.5v-2.5h-2v-7z" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round"/><path d="M6.6 6.2a1.5 1.5 0 112 1.4c-.4.2-.6.5-.6.9" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round"/></svg> },
  { href: '/directory', label: 'People', pages: [{ href: '/directory', label: 'Directory' }, { href: '/map', label: 'Map' }, { href: '/gigs', label: 'Gig Board' }],
    icon: <svg width="15" height="15" viewBox="0 0 16 16" fill="none"><circle cx="8" cy="6" r="3" stroke="currentColor" strokeWidth="1.3"/><path d="M2 14c0-3 2.7-5 6-5s6 2 6 5" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round"/></svg> },
  { href: '/links', label: 'Library', pages: [{ href: '/links', label: 'Links' }, { href: '/resources', label: 'Resources' }, { href: '/pricing', label: 'Pricing' }],
    icon: <svg width="15" height="15" viewBox="0 0 16 16" fill="none"><path d="M6.5 9.5a3.5 3.5 0 005 0l2-2a3.5 3.5 0 00-5-5L7 4" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round"/><path d="M9.5 6.5a3.5 3.5 0 00-5 0l-2 2a3.5 3.5 0 005 5L9 12" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round"/></svg> },
]

const pagesOf = item => item.pages || [{ href: item.href, label: item.label }]
const groupFor = pathname => NAV.find(n => pagesOf(n).some(p => p.href === pathname))
const newIn = (pages, newCounts) => pages.reduce((sum, p) => sum + (newCounts?.[NEW_SECTIONS[p.href]?.key] || 0), 0)
const Badge = ({ n }) => (n > 0 ? <span className="nav-badge" aria-label={`${n} new`}>{n > 9 ? '9+' : n}</span> : null)

// A sidebar section that opens to show its pages.
function NavGroup({ item, pathname, newCounts }) {
  const inside = item.pages.some(p => p.href === pathname)
  const [open, setOpen] = useState(inside)
  useEffect(() => { if (inside) setOpen(true) }, [inside])
  const id = `nav-${item.label.toLowerCase()}`
  return (
    <div className={`nav-group${open ? ' open' : ''}`}>
      <button type="button" className={`nav-item nav-group-head${inside ? ' within' : ''}`} aria-expanded={open} aria-controls={id} onClick={() => setOpen(o => !o)}>
        {item.icon}
        {item.label}
        {!open && <Badge n={newIn(item.pages, newCounts)} />}
        <svg className="nav-chevron" width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true"><path d="M3 2l3.5 3L3 8" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round"/></svg>
      </button>
      {open && (
        <div className="nav-sub" id={id}>
          {item.pages.map(p => (
            <Link key={p.href} href={p.href} className={`nav-item nav-subitem${p.href === pathname ? ' active' : ''}`} aria-current={p.href === pathname ? 'page' : undefined}>
              {p.label}
              <Badge n={newIn([p], newCounts)} />
            </Link>
          ))}
        </div>
      )}
    </div>
  )
}

// Tabs between the pages of one sidebar section, e.g. Links | Resources | Pricing.
function SubTabs({ pathname, newCounts }) {
  const group = groupFor(pathname)
  if (!group?.pages) return null
  return (
    <nav className="subtabs" aria-label={group.label}>
      {group.pages.map(p => {
        const n = newCounts?.[NEW_SECTIONS[p.href]?.key] || 0
        return (
          <Link key={p.href} href={p.href} className={`subtab${p.href === pathname ? ' active' : ''}`} aria-current={p.href === pathname ? 'page' : undefined}>
            {p.label}
            {n > 0 && <span className="nav-badge" aria-label={`${n} new`}>{n > 9 ? '9+' : n}</span>}
          </Link>
        )
      })}
    </nav>
  )
}

// Which pages and recordings members open (admin Overview). One quiet call per
// page; the database ignores repeats within 10 minutes and non-members.
const UUID = /^[0-9a-f-]{36}$/i
function useLogView(pathname, query, isReady) {
  const v = typeof query.v === 'string' && UUID.test(query.v) ? query.v : null
  useEffect(() => {
    if (!isReady) return
    supabase.rpc('log_view', { p_path: pathname, p_recording: v }).then(() => {}, () => {})
  }, [pathname, v, isReady])
}

export default function Layout({ children }) {
  const { pathname, query, isReady } = useRouter()
  useLogView(pathname, query, isReady)
  const flags = useFlags()
  const [mobileOpen, setMobileOpen] = useState(false)

  // "New since your last visit" counts for the nav. The section you're on reads
  // 0, and opening a section marks it as seen for next time.
  const currentKey = NEW_SECTIONS[pathname]?.key
  const newCounts = useNewCounts(currentKey)
  const anyNew = !!newCounts && Object.values(newCounts).some(n => n > 0)
  useEffect(() => {
    if (currentKey) markSeen(currentKey)
  }, [currentKey])

  // Below the 768px breakpoint the sidebar becomes a slide-in drawer -
  // close it automatically on every navigation so it doesn't stay open
  // over the new page.
  useEffect(() => {
    setMobileOpen(false)
  }, [pathname])

  async function logout() {
    markExplicitLogout()
    await supabase.auth.signOut()
    window.location.href = '/login'
  }

  return (
    <div className="layout">
      {/* Mobile-only top bar - hidden on desktop via CSS, this is the
          member's only way to open the nav once the sidebar collapses
          below 768px. */}
      <div className="mobile-topbar">
        <button
          className="mobile-menu-btn"
          onClick={() => setMobileOpen(v => !v)}
          aria-label={mobileOpen ? 'Close menu' : 'Open menu'}
          aria-expanded={mobileOpen}
        >
          {anyNew && !mobileOpen && <span className="menu-dot" aria-hidden="true" />}
          {mobileOpen ? (
            <svg width="18" height="18" viewBox="0 0 16 16" fill="none"><path d="M3 3l10 10M13 3L3 13" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/></svg>
          ) : (
            <svg width="18" height="18" viewBox="0 0 16 16" fill="none"><path d="M2 4h12M2 8h12M2 12h12" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/></svg>
          )}
        </button>
        <Link href="/" className="mobile-topbar-logo">The Rad Pad</Link>
        <button type="button" className="mobile-search-btn" aria-label="Search the hub" onClick={() => window.dispatchEvent(new Event('radpad:open-search'))}>
          <svg width="18" height="18" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true"><circle cx="7" cy="7" r="4.5" /><path d="M10.5 10.5L14 14" /></svg>
        </button>
      </div>

      {mobileOpen && <div className="mobile-backdrop" onClick={() => setMobileOpen(false)} />}

      <aside className={`sidebar${mobileOpen ? ' mobile-open' : ''}`}>
        <div className="logo-wrap">
          <Link href="/" className="logo">The Rad Pad</Link>
          <span className="logo-sub">Members Hub</span>
        </div>
        <button type="button" className="side-search" onClick={() => window.dispatchEvent(new Event('radpad:open-search'))}>
          <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true"><circle cx="7" cy="7" r="4.5" /><path d="M10.5 10.5L14 14" /></svg>
          <span>Search</span>
          <kbd>⌘K</kbd>
        </button>
        <nav>
          {NAV.filter(n => n.href !== '/ask' || flags?.ask).map(item => {
            if (item.pages) return <NavGroup key={item.href} item={item} pathname={pathname} newCounts={newCounts} />
            const { href, label, icon } = item
            const n = newIn(pagesOf(item), newCounts)
            const on = pathname === href
            return (
              <Link
                key={href}
                href={href}
                className={`nav-item${on ? ' active' : ''}`}
                aria-current={on ? 'page' : undefined}
              >
                {icon}
                {label}
                {n > 0 && <span className="nav-badge" aria-label={`${n} new`}>{n > 9 ? '9+' : n}</span>}
              </Link>
            )
          })}
        </nav>
        <button type="button" className="side-refer" onClick={() => { setMobileOpen(false); openReferPanel() }}>
          <span aria-hidden="true">🤝</span>
          <span className="side-refer-text"><b>Refer someone</b><small>Copy the invite link</small></span>
        </button>
        <div className="sidebar-footer">
          <div style={{ fontFamily: 'var(--font-mono)', fontSize: 11, letterSpacing: '0.14em', color: 'var(--muted)', textTransform: 'uppercase', marginBottom: 10 }}>
            Referral-Only Community
          </div>
          <button
            onClick={logout}
            style={{ background: 'none', border: '1px solid var(--border)', borderRadius: 6, padding: '6px 10px', color: 'var(--muted)', fontFamily: 'var(--font-mono)', fontSize: 11, cursor: 'pointer', letterSpacing: '0.1em', textTransform: 'uppercase' }}
          >
            Log Out
          </button>
        </div>
      </aside>
      <main className="main">
        <SubTabs pathname={pathname} newCounts={newCounts} />
        {children}
      </main>
      <Toaster />
      <CommandPalette />
      <ReferPanel />
    </div>
  )
}

// The new-member checklist. Profile and map pin come from the database
// (my_setup); the other steps are remembered in this browser when the member
// does them (watching a call, adding calls to a calendar, opening Slack).

import { useState, useEffect, useCallback } from 'react'
import { supabase } from './supabase'

const KEY = step => `radpad:setup:${step}`
const EVENT = 'radpad:setup-changed'

export function markSetup(step) {
  try {
    if (window.localStorage.getItem(KEY(step))) return
    window.localStorage.setItem(KEY(step), String(Date.now()))
    window.dispatchEvent(new Event(EVENT))
  } catch { /* storage blocked: the step just won't stay ticked */ }
}

const done = step => { try { return !!window.localStorage.getItem(KEY(step)) } catch { return false } }

export const SLACK_INVITE_URL = 'https://join.slack.com/t/theradpad/shared_invite/zt-4g2061uac-LAMjO5vFh8BzkxeRKgyMsQ'

export function useSetup() {
  const [db, setDb] = useState(null) // { name, has_profile, profile_approved, has_pin }
  const [local, setLocal] = useState({})

  const readLocal = useCallback(() => setLocal({ slack: done('slack'), watched: done('watched'), calendar: done('calendar'), hidden: done('hidden') }), [])

  useEffect(() => {
    let live = true
    supabase.rpc('my_setup').then(({ data }) => { if (live) setDb(data || {}) }, () => live && setDb({}))
    readLocal()
    window.addEventListener(EVENT, readLocal)
    window.addEventListener('storage', readLocal)
    return () => { live = false; window.removeEventListener(EVENT, readLocal); window.removeEventListener('storage', readLocal) }
  }, [readLocal])

  if (!db) return { loading: true }
  const steps = [
    { id: 'profile', label: db.has_profile && !db.profile_approved ? 'Directory profile sent, waiting for approval' : 'Add your Directory profile', hint: 'So members can find you for referrals and collabs.', done: !!db.has_profile, href: '/directory?add=1', cta: 'Add profile' },
    { id: 'pin', label: 'Pin yourself on the map', hint: 'See who works near you.', done: !!db.has_pin, href: '/map?add=1', cta: 'Add pin' },
    { id: 'slack', label: 'Join the Slack and say hi', hint: 'Where the day-to-day conversation happens.', done: local.slack, external: SLACK_INVITE_URL, cta: 'Open Slack' },
    { id: 'watched', label: 'Watch a call recording', hint: 'Start with the latest call.', done: local.watched, href: '/recordings', cta: 'Browse calls' },
    { id: 'calendar', label: 'Add the calls to your calendar', hint: 'One tap, and every call shows up on its own.', done: local.calendar, href: '/calendar', cta: 'Open calendar' },
  ]
  return { loading: false, name: db.name || '', steps, doneCount: steps.filter(s => s.done).length, hidden: local.hidden }
}

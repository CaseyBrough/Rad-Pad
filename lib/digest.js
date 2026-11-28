// Server-only: gathers this week's digest content with the admin passphrase.
import { supabase } from './supabase'
import { weeklyDigestEmail } from './emails/memberEmails'

const rows = async (k, t) => { const { data, error } = await supabase.rpc('admin_rows', { k, p_table: t }); if (error) throw new Error(error.message); return data || [] }
const ymd = d => d.toISOString().slice(0, 10)
const isNotice = e => /^\s*no\s+call\b/i.test(e.title || '') || String(e.duration || '').trim() === '0'

export async function buildDigest(k, intro) {
  const [events, recs, members, pins, links] = await Promise.all(['events', 'recordings', 'members', 'map_pins', 'links'].map(t => rows(k, t)))
  const now = new Date()
  const today = ymd(new Date(now.getTime() - 5 * 3600e3)) // US Eastern-ish day
  const in14 = ymd(new Date(now.getTime() + 14 * 864e5))
  const since = new Date(now.getTime() - 8 * 864e5)
  const sinceDay = ymd(since)
  const recent = r => (r.created_at && new Date(r.created_at) >= since)

  const calls = events.filter(e => e.event_date && e.event_date >= today && e.event_date <= in14 && !isNotice(e))
    .sort((a, b) => a.event_date.localeCompare(b.event_date)).slice(0, 3)
  let topics = []
  if (calls[0]) {
    const { data } = await supabase.rpc('admin_call_social', { k, p_event: calls[0].id })
    topics = (data?.topics || []).filter(t => !t.hidden).sort((a, b) => b.votes - a.votes).slice(0, 3).map(t => t.body)
  }
  let recordings = recs.filter(r => (r.date && r.date >= sinceDay) || recent(r))
    .sort((a, b) => String(b.date || '').localeCompare(String(a.date || ''))).slice(0, 4)
  // Quiet week: still point at the latest call.
  const catchUp = recordings.length === 0
  if (catchUp) recordings = [...recs].filter(r => r.video_url).sort((a, b) => String(b.date || '').localeCompare(String(a.date || ''))).slice(0, 1)
  const newMembers = members.filter(m => m.approved && recent(m)).map(m => m.name).filter(Boolean)
  const newPins = pins.filter(p => p.approved && recent(p)).length
  const perks = links.filter(l => l.approved && recent(l) && (l.perk_code || l.perk_note))

  const mail = weeklyDigestEmail({ intro, calls, topics, recordings, catchUp, newMembers, newPins, perks })
  return { ...mail, stats: { calls: calls.length, topics: topics.length, recordings: catchUp ? 0 : recordings.length, newMembers: newMembers.length, newPins, perks: perks.length } }
}

// Server-only: gathers the member digest's content. k is the admin passphrase
// or the cron key (digest_rows takes either). sinceDays is how far back "new"
// reaches: the gap since the last digest, plus a day.
import { supabase } from './supabase'
import { weeklyDigestEmail } from './emails/memberEmails'

const rows = async (k, t) => { const { data, error } = await supabase.rpc('digest_rows', { k, p_table: t }); if (error) throw new Error(error.message); return data || [] }
const ymd = d => d.toISOString().slice(0, 10)
const isNotice = e => /^\s*no\s+call\b/i.test(e.title || '') || String(e.duration || '').trim() === '0'

// "New" reaches back one cycle plus a day.
export const sinceDaysFor = schedule => (schedule?.every_days || 14) + 1

export async function buildDigest(k, intro, sinceDays = 15) {
  const [events, recs, members, pins, links] = await Promise.all(['events', 'recordings', 'members', 'map_pins', 'links'].map(t => rows(k, t)))
  const now = new Date()
  const today = ymd(new Date(now.getTime() - 5 * 3600e3)) // US Eastern-ish day
  const in14 = ymd(new Date(now.getTime() + 14 * 864e5))
  const since = new Date(now.getTime() - sinceDays * 864e5)
  const sinceDay = ymd(since)
  const recent = r => (r.created_at && new Date(r.created_at) >= since)

  const calls = events.filter(e => e.event_date && e.event_date >= today && e.event_date <= in14 && !isNotice(e))
    .sort((a, b) => a.event_date.localeCompare(b.event_date)).slice(0, 3)
  let topics = []
  if (calls[0]) {
    const { data } = await supabase.rpc('digest_topics', { k, p_event: calls[0].id })
    topics = Array.isArray(data) ? data.slice(0, 3) : []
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
  // Nothing coming up and nothing new: the cron skips this round.
  const quiet = calls.length === 0 && catchUp && newMembers.length === 0 && perks.length === 0
  return { ...mail, quiet, stats: { calls: calls.length, topics: topics.length, recordings: catchUp ? 0 : recordings.length, newMembers: newMembers.length, newPins, perks: perks.length } }
}

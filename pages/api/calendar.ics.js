import { supabase } from '../../lib/supabase'
import { buildFeed } from '../../lib/calendar'

// The subscribable calendar: https://www.theradpad.org/api/calendar.ics?t=<token>
// Google / Apple / Outlook re-fetch it on their own schedule, so new and changed
// calls show up without anyone re-importing. The token (site_settings.feed_token)
// (checked inside the database) keeps the Zoom links out of casual view; the Calendar page shows members the
// full link. Without the right token this returns 404.

export default async function handler(req, res) {
  // events_feed checks the token in the database and returns null when it is wrong.
  const t = typeof req.query.t === 'string' ? req.query.t : ''
  if (!t) return res.status(404).send('Not found')
  const { data: events, error } = await supabase.rpc('events_feed', { p_token: t })
  if (error) return res.status(502).send('Calendar unavailable')
  if (!Array.isArray(events)) return res.status(404).send('Not found')

  res.setHeader('Content-Type', 'text/calendar; charset=utf-8')
  res.setHeader('Content-Disposition', 'inline; filename="the-rad-pad.ics"')
  res.setHeader('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=120')
  res.status(200).send(buildFeed(events || []))
}

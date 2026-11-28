import Anthropic from '@anthropic-ai/sdk'
import { memberFromRequest } from '../../lib/memberAuth'
import { askThePad } from '../../lib/askPad'
import { supabase } from '../../lib/supabase'

// Ask the Pad. POST { question } with the member's session token.
// 15 questions per member per 24 hours. Every question is logged for the admin.

export const config = { maxDuration: 120 }
const DAILY = 15

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store')
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return res.status(405).json({ error: 'method-not-allowed' }) }
  const member = await memberFromRequest(req)
  if (!member) return res.status(401).json({ error: 'sign-in' })
  const question = String(req.body?.question || '').trim()
  if (question.length < 4 || question.length > 500) return res.status(400).json({ error: 'bad-question', detail: 'Ask a question between 4 and 500 characters.' })
  // Paused from the admin: refuse before anything is sent to Claude (no cost).
  const { data: flags } = await supabase.rpc('feature_flags')
  if (!flags?.ask) return res.status(503).json({ error: 'paused', detail: 'Ask the Pad is paused for now.' })
  if (!process.env.ANTHROPIC_API_KEY || !process.env.CRON_SECRET) return res.status(503).json({ error: 'not-configured' })

  const { data: used } = await supabase.rpc('ask_used_today', { k: process.env.CRON_SECRET, p_email: member.email })
  if ((used || 0) >= DAILY) return res.status(429).json({ error: 'limit', detail: `You’ve asked ${DAILY} questions today. Try again tomorrow.` })

  try {
    const out = await askThePad(question)
    await supabase.rpc('ask_record', { k: process.env.CRON_SECRET, p_email: member.email, p_question: question, p_answer: out.answer, p_sources: out.sources })
    return res.status(200).json({ answer: out.answer, sources: out.sources, left: DAILY - (used || 0) - 1 })
  } catch (e) {
    if (e instanceof Anthropic.RateLimitError) return res.status(429).json({ error: 'busy', detail: 'Lots of questions right now. Try again in a minute.' })
    if (e instanceof Anthropic.APIError) return res.status(502).json({ error: 'model', detail: 'The answer engine had a problem. Try again.' })
    return res.status(500).json({ error: 'failed', detail: e.message })
  }
}

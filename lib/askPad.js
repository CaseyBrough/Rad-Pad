// Server-only: Ask the Pad. Claude searches the call transcripts (full-text
// search in Postgres) and answers with citations to the exact minute.
import Anthropic from '@anthropic-ai/sdk'
import { betaZodTool } from '@anthropic-ai/sdk/helpers/beta/zod'
import * as z from 'zod/v4'
import { supabase } from './supabase'

const stamp = s => {
  if (s == null) return ''
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = Math.floor(s % 60)
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(x).padStart(2, '0')}` : `${m}:${String(x).padStart(2, '0')}`
}

const SYSTEM = `You answer questions for members of The Rad Pad, a private community of video production business owners, using what was said on the community's recorded calls.
Always search the calls before answering. Search with short keyword queries (2-5 words), and try 2-3 different phrasings or angles when the first search is thin.
Answer only from the search results. If the calls don't cover the question, say so plainly in one or two sentences and suggest asking it on the next call.
Write like a sharp peer: direct, specific, practical. Use the real numbers, prices, tools and names from the calls. No hype words, no em dashes, no emoji. Keep it under 220 words. Short paragraphs or a short list are fine.
Cite every claim right after it with a marker in exactly this form: [[RECORDING_ID@SECONDS]], copied from the search result it came from (for example [[3f2a...@1830]]). Use only markers that appeared in search results.`

export async function askThePad(question) {
  const key = process.env.CRON_SECRET
  const seen = new Map() // "id@s" -> { recording_id, title, date, start_s }

  const searchCalls = betaZodTool({
    name: 'search_calls',
    description: 'Full-text search over the transcripts of every recorded Rad Pad call. Returns the best-matching 90-second passages with the call title, date and start time.',
    inputSchema: z.object({ query: z.string().describe('2-5 keywords, e.g. "raw footage pricing" or "retainer contract"') }),
    run: async ({ query }) => {
      const { data, error } = await supabase.rpc('transcript_search', { k: key, p_query: query, p_limit: 8 })
      if (error) return `Search failed: ${error.message}`
      if (!data?.length) return 'No matching passages. Try different keywords.'
      return data.map(c => {
        const marker = `${c.recording_id}@${c.start_s ?? 0}`
        seen.set(marker, { recording_id: c.recording_id, title: c.title, date: c.date, start_s: c.start_s ?? 0, host: c.host })
        return `[[${marker}]] "${c.title}" (${c.date || 'date unknown'}${c.host ? `, host ${c.host}` : ''}) at ${stamp(c.start_s) || 'start'}:\n${c.text}`
      }).join('\n\n---\n\n')
    },
  })

  const client = new Anthropic()
  const final = await client.beta.messages.toolRunner({
    model: 'claude-opus-5-5',
    max_tokens: 16000,
    max_iterations: 6,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort: 'low' },
    system: SYSTEM,
    tools: [searchCalls],
    messages: [{ role: 'user', content: question }],
  })
  if (final.stop_reason === 'refusal') throw new Error('That question can’t be answered here.')
  const text = final.content.filter(b => b.type === 'text').map(b => b.text).join('\n').trim()

  // Keep only citations that came from real search results; list each source once.
  const used = []
  const answer = text
    .replace(/\[\[(?![0-9a-f-]{36}@\d+\]\])[^\]]*\]\]/g, '') // malformed markers
    .replace(/\[\[([0-9a-f-]{36})@(\d+)\]\]/g, (all, id, s) => {
      const src = seen.get(`${id}@${s}`)
      if (!src) return ''
      if (!used.some(u => u.recording_id === id && u.start_s === Number(s))) used.push(src)
      return all
    })
    .replace(/ {2,}/g, ' ').replace(/ +([.,;:])/g, '$1')
  return { answer, sources: used, model: final.model }
}

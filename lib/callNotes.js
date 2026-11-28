// Server-only: turns a call transcript into call notes with Claude.
// Env: ANTHROPIC_API_KEY (Vercel, production).

import Anthropic from '@anthropic-ai/sdk'
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod'
import * as z from 'zod/v4'

export const NotesSchema = z.object({
  summary: z.string().describe('2-3 sentences: what the call was about and the main point a member should leave with.'),
  takeaways: z.array(z.string()).describe('4-6 specific, actionable takeaways. Numbers, names and tactics over generalities.'),
  chapters: z.array(z.object({
    start_seconds: z.number().describe('Start time in seconds, taken from the transcript timestamps.'),
    title: z.string().describe('Short chapter title, 2-7 words.'),
  })).describe('6-14 chapters in time order. The first starts at 0.'),
  mentioned: z.array(z.object({
    name: z.string().describe('Tool, product, book, service or resource mentioned.'),
    note: z.string().describe('One short line on why it came up.'),
  })).describe('Tools and resources mentioned that a member might look up. Empty if none.'),
})

const SYSTEM = `You write call notes for The Rad Pad, a private community of video production business owners.
Members use the notes to decide what to watch and to jump to the right moment.
Write plainly and specifically, like a sharp peer, not a marketer. No hype words, no em dashes, no emoji.
Use the speakers' real numbers, prices, tools and examples. Never invent anything that is not in the transcript.
Chapter start times must come from the [mm:ss] or [h:mm:ss] timestamps in the transcript.`

const fmt = s => {
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = Math.floor(s % 60)
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}`
}

// [{ start, text }] -> one line per ~30 seconds: "[12:30] words words words"
export function linesFromSnippets(snippets) {
  const out = []
  let cur = null
  for (const s of snippets) {
    const text = String(s.text || '').replace(/\s+/g, ' ').trim()
    if (!text) continue
    if (!cur || s.start - cur.start >= 30) { cur && out.push(cur); cur = { start: s.start, text } }
    else cur.text += ` ${text}`
  }
  if (cur) out.push(cur)
  return out.map(l => `[${fmt(l.start)}] ${l.text}`).join('\n')
}

export async function draftCallNotes({ title, host, date, callType, description, transcript }) {
  const client = new Anthropic()
  const header = [`Title: ${title}`, host && `Host: ${host}`, date && `Date: ${date}`, callType && `Type: ${callType}`, description && `Existing description: ${description}`].filter(Boolean).join('\n')
  const response = await client.beta.messages.parse({
    model: 'claude-opus-5-5',
    max_tokens: 16000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    system: SYSTEM,
    output_config: { effort: 'medium', format: betaZodOutputFormat(NotesSchema) },
    messages: [{ role: 'user', content: `${header}\n\n<transcript>\n${transcript}\n</transcript>\n\nWrite the call notes.` }],
  })
  if (response.stop_reason === 'refusal') throw new Error('The model declined to write notes for this transcript.')
  if (response.stop_reason === 'max_tokens') throw new Error('The notes were cut off. Try again.')
  if (!response.parsed_output) throw new Error('The notes came back in an unexpected shape. Try again.')
  const n = response.parsed_output
  return {
    summary: n.summary.trim(),
    takeaways: n.takeaways.map(t => t.trim()).filter(Boolean),
    chapters: n.chapters.filter(c => Number.isFinite(c.start_seconds) && c.start_seconds >= 0).sort((a, b) => a.start_seconds - b.start_seconds).map(c => ({ t: Math.round(c.start_seconds), title: c.title.trim() })),
    mentioned: n.mentioned.map(m => ({ name: m.name.trim(), note: m.note.trim() })).filter(m => m.name),
    model: response.model,
    drafted_at: new Date().toISOString(),
  }
}

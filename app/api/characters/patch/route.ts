import type { Hook, Graph, Card, CharacterSheet, AuditIssue } from '@/lib/types'
import { buildCharacterPatchPrompt } from '@/lib/prompts/patch'
import { openrouterStream } from '@/lib/openrouter'

export async function POST(req: Request) {
  try {
    const { hook, graph, cards, current, issues } = (await req.json()) as {
      hook: Hook
      graph: Graph
      cards: Card[]
      current: CharacterSheet
      issues: AuditIssue[]
    }
    if (!current?.name || !issues) {
      return Response.json({ error: '필수 입력 누락 (current/issues)' }, { status: 400 })
    }
    const prompt = buildCharacterPatchPrompt(hook, graph, cards, current, issues)
    return await openrouterStream({ prompt, maxTokens: 4000, signal: req.signal, title: `MM-Patch-${current.name}` })
  } catch (err) {
    console.error('characters/patch error:', err)
    return Response.json({ error: (err as Error).message }, { status: 500 })
  }
}

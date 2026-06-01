import type { Hook, Graph, CardSkeletonEntry } from '@/lib/types'
import { buildCardsPrompt } from '@/lib/prompts/cards'
import { openrouterStream } from '@/lib/openrouter'

export async function POST(req: Request) {
  try {
    const { hook, graph, entries } = (await req.json()) as {
      hook: Hook
      graph: Graph
      entries: CardSkeletonEntry[]
    }
    if (!hook || !graph?.atoms?.length) {
      return Response.json({ error: 'hook/graph 누락' }, { status: 400 })
    }
    if (!Array.isArray(entries) || entries.length === 0) {
      return Response.json({ error: 'skeleton entries 누락' }, { status: 400 })
    }
    const prompt = buildCardsPrompt(hook, graph, entries)
    return await openrouterStream({ prompt, maxTokens: 12000, signal: req.signal, title: 'MM-Cards' })
  } catch (err) {
    console.error('cards/generate error:', err)
    return Response.json({ error: (err as Error).message }, { status: 500 })
  }
}

import type { Hook, Graph } from '@/lib/types'
import { buildCardsPrompt } from '@/lib/prompts/cards'
import { openrouterStream } from '@/lib/openrouter'

export async function POST(req: Request) {
  try {
    const { hook, graph } = (await req.json()) as { hook: Hook; graph: Graph }
    if (!hook || !graph?.atoms?.length) {
      return Response.json({ error: 'hook/graph 누락' }, { status: 400 })
    }
    const prompt = buildCardsPrompt(hook, graph)
    return await openrouterStream({ prompt, maxTokens: 12000, signal: req.signal, title: 'MM-Cards' })
  } catch (err) {
    console.error('cards/generate error:', err)
    return Response.json({ error: (err as Error).message }, { status: 500 })
  }
}

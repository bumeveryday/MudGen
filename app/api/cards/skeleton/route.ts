import type { Hook, Graph } from '@/lib/types'
import { buildCardsSkeletonPrompt } from '@/lib/prompts/cardsSkeleton'
import { openrouterStream } from '@/lib/openrouter'

export async function POST(req: Request) {
  try {
    const { hook, graph } = (await req.json()) as { hook: Hook; graph: Graph }
    if (!hook || !graph?.atoms?.length) {
      return Response.json({ error: 'hook/graph 누락' }, { status: 400 })
    }
    const prompt = buildCardsSkeletonPrompt(hook, graph)
    return await openrouterStream({ prompt, maxTokens: 16000, signal: req.signal, title: 'MM-CardsSkeleton' })
  } catch (err) {
    console.error('cards/skeleton error:', err)
    return Response.json({ error: (err as Error).message }, { status: 500 })
  }
}

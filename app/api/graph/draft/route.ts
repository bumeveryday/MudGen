import type { Hook } from '@/lib/types'
import { buildGraphDraftPrompt } from '@/lib/prompts/graph'
import { openrouterStream } from '@/lib/openrouter'

export async function POST(req: Request) {
  try {
    const { hook } = (await req.json()) as { hook: Hook }
    if (!hook?.prose || !hook?.playerCount) {
      return Response.json({ error: 'hook 누락' }, { status: 400 })
    }
    const prompt = buildGraphDraftPrompt(hook)
    return await openrouterStream({ prompt, maxTokens: 4000, signal: req.signal, title: 'MM-Graph' })
  } catch (err) {
    console.error('graph/draft error:', err)
    return Response.json({ error: (err as Error).message }, { status: 500 })
  }
}

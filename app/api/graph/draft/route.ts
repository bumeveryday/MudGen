import type { Hook } from '@/lib/types'
import { buildGraphDraftPrompt, type GraphPriorDraft } from '@/lib/prompts/graph'
import { openrouterStream } from '@/lib/openrouter'

export async function POST(req: Request) {
  try {
    const { hook, promptOverride, priorDraft } = (await req.json()) as {
      hook: Hook
      promptOverride?: string
      priorDraft?: GraphPriorDraft
    }
    if (!hook?.prose || !hook?.playerCount) {
      return Response.json({ error: 'hook 누락' }, { status: 400 })
    }
    const overrideClean = typeof promptOverride === 'string' ? promptOverride.trim() : ''
    const prompt = overrideClean || buildGraphDraftPrompt(hook, priorDraft)
    return await openrouterStream({ prompt, maxTokens: 8000, signal: req.signal, title: 'MM-Graph' })
  } catch (err) {
    console.error('graph/draft error:', err)
    return Response.json({ error: (err as Error).message }, { status: 500 })
  }
}

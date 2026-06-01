import type { Hook } from '@/lib/types'
import { buildGraphDraftPrompt, type GraphPriorDraft } from '@/lib/prompts/graph'

export async function POST(req: Request) {
  try {
    const { hook, priorDraft } = (await req.json()) as {
      hook: Hook
      priorDraft?: GraphPriorDraft
    }
    if (!hook?.prose || !hook?.playerCount) {
      return Response.json({ error: 'hook 누락' }, { status: 400 })
    }
    const prompt = buildGraphDraftPrompt(hook, priorDraft)
    return Response.json({ prompt })
  } catch (err) {
    console.error('graph/draft/preview error:', err)
    return Response.json({ error: (err as Error).message }, { status: 500 })
  }
}

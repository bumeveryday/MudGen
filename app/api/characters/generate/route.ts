import type { Hook, Graph, Card } from '@/lib/types'
import { buildCharacterPrompt } from '@/lib/prompts/character'
import { openrouterStream } from '@/lib/openrouter'

export async function POST(req: Request) {
  try {
    const { hook, graph, cards, targetName } = (await req.json()) as {
      hook: Hook
      graph: Graph
      cards: Card[]
      targetName: string
    }
    if (!hook || !graph || !cards || !targetName) {
      return Response.json({ error: '필수 입력 누락 (hook/graph/cards/targetName)' }, { status: 400 })
    }
    if (!graph.playerNames.includes(targetName)) {
      return Response.json({ error: `targetName="${targetName}" 이 playerNames 에 없음` }, { status: 400 })
    }
    const prompt = buildCharacterPrompt(hook, graph, cards, targetName)
    return await openrouterStream({ prompt, maxTokens: 8000, signal: req.signal, title: `MM-Char-${targetName}` })
  } catch (err) {
    console.error('characters/generate error:', err)
    return Response.json({ error: (err as Error).message }, { status: 500 })
  }
}

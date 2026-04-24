import type {
  Hook, Graph, Card, AuditIssue, AuditorKind, AuditorResult, AuditReport,
} from '@/lib/types'
import { buildAuditorPrompt } from '@/lib/prompts/auditors'
import { geminiCall } from '@/lib/gemini'
import { ollamaCall } from '@/lib/ollama'
import { parseJSON } from '@/lib/utils'

const AUDITORS: AuditorKind[] = ['timeline', 'geography', 'consistency', 'misreading']

async function runAuditor(
  kind: AuditorKind,
  hook: Hook,
  graph: Graph,
  cards: Card[],
  provider: 'gemini' | 'local' = 'gemini'
): Promise<AuditorResult> {
  const prompt = buildAuditorPrompt(kind, 'cards', hook, graph, cards)
  
  let raw: string
  if (provider === 'local') {
    // 로컬 Gemma 모델 사용 (Ollama)
    raw = await ollamaCall({ prompt, model: 'gemma2' }) // 사용자의 gemma 4 모델명에 맞춰 수정 가능
  } else {
    // 클라우드 Gemini 사용
    raw = await geminiCall({ userPrompt: prompt, maxTokens: 3000 })
  }

  const parsed = parseJSON<{ issues: AuditIssue[] }>(raw)
  return {
    kind,
    issues: parsed?.issues ?? [],
    raw,
  }
}

export async function POST(req: Request) {
  try {
    const { hook, graph, cards, provider = 'gemini' } = (await req.json()) as {
      hook: Hook; graph: Graph; cards: Card[]; provider?: 'gemini' | 'local'
    }
    if (!hook || !graph || !cards) {
      return Response.json({ error: '필수 입력 누락' }, { status: 400 })
    }
    const settled = await Promise.allSettled(
      AUDITORS.map(k => runAuditor(k, hook, graph, cards, provider)),
    )
    const results: AuditorResult[] = AUDITORS.map((kind, i) => {
      const s = settled[i]
      if (s.status === 'fulfilled') return s.value
      return { kind, issues: [], raw: `[감사 실패: ${(s.reason as Error).message ?? s.reason}]` }
    })
    const hasBlocking = results.some(r => r.issues.some(is => is.severity === 'blocking'))
    const report: AuditReport = {
      targetLayer: 'cards',
      results,
      hasBlocking,
      createdAt: new Date().toISOString(),
    }
    return Response.json(report)
  } catch (err) {
    console.error('cards/audit error:', err)
    return Response.json({ error: (err as Error).message }, { status: 500 })
  }
}

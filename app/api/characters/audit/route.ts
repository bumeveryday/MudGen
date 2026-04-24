import type {
  Hook, Graph, Card, CharacterSheet, AuditIssue, AuditorKind, AuditorResult, AuditReport,
} from '@/lib/types'
import { buildAuditorPrompt } from '@/lib/prompts/auditors'
import { geminiCall } from '@/lib/gemini'
import { parseJSON } from '@/lib/utils'

// characters 단계는 misreading 제외 (spec §5.1)
const AUDITORS: AuditorKind[] = ['timeline', 'geography', 'consistency']

async function runAuditor(
  kind: AuditorKind,
  hook: Hook,
  graph: Graph,
  cards: Card[],
  sheets: CharacterSheet[],
): Promise<AuditorResult> {
  const prompt = buildAuditorPrompt(kind, 'characters', hook, graph, cards, sheets)
  const raw = await geminiCall({ userPrompt: prompt, maxTokens: 3000 })
  const parsed = parseJSON<{ issues: AuditIssue[] }>(raw)
  return {
    kind,
    issues: parsed?.issues ?? [],
    raw,
  }
}

export async function POST(req: Request) {
  try {
    const { hook, graph, cards, characters } = (await req.json()) as {
      hook: Hook; graph: Graph; cards: Card[]; characters: CharacterSheet[]
    }
    if (!hook || !graph || !cards || !characters) {
      return Response.json({ error: '필수 입력 누락' }, { status: 400 })
    }
    const settled = await Promise.allSettled(
      AUDITORS.map(k => runAuditor(k, hook, graph, cards, characters)),
    )
    const results: AuditorResult[] = AUDITORS.map((kind, i) => {
      const s = settled[i]
      if (s.status === 'fulfilled') return s.value
      return { kind, issues: [], raw: `[감사 실패: ${(s.reason as Error).message ?? s.reason}]` }
    })
    const hasBlocking = results.some(r => r.issues.some(is => is.severity === 'blocking'))
    const report: AuditReport = {
      targetLayer: 'characters',
      results,
      hasBlocking,
      createdAt: new Date().toISOString(),
    }
    return Response.json(report)
  } catch (err) {
    console.error('characters/audit error:', err)
    return Response.json({ error: (err as Error).message }, { status: 500 })
  }
}

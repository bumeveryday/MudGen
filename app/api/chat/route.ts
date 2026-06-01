/**
 * 인앱 챗봇 SSE 라우트.
 * - 로컬 Ollama (gemma4:e4b) 로 스트림.
 * - projectId 가 들어오면 서버에서 직접 readProject + getActive 후 시스템 프롬프트 합성.
 *   클라이언트가 graph/cards 통째로 보내지 않게 해서 페이로드를 작게 유지.
 * - Ollama 미실행/연결 실패는 503 으로 변환 (안내 메시지 제공).
 */

import { ollamaChatStream, type ChatMessage } from '@/lib/ollama'
import { buildSystemPrompt } from '@/lib/chatContext'
import { readProject, getActive } from '@/lib/projectStore'

interface ChatRequestBody {
  messages: { role: 'user' | 'assistant'; content: string }[]
  projectId?: string | null
}

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as ChatRequestBody
    const userMessages = Array.isArray(body.messages) ? body.messages : []
    if (userMessages.length === 0) {
      return Response.json({ error: 'messages 비어있음' }, { status: 400 })
    }
    for (const m of userMessages) {
      if (m.role !== 'user' && m.role !== 'assistant') {
        return Response.json({ error: 'role 은 user|assistant 만 허용' }, { status: 400 })
      }
      if (typeof m.content !== 'string') {
        return Response.json({ error: 'content 는 문자열이어야 함' }, { status: 400 })
      }
    }

    let project = null
    let active: ReturnType<typeof getActive> = { graph: null, cards: null, characters: null }
    if (body.projectId) {
      // path traversal 차단 — id 는 영숫자/하이픈/언더바만 허용
      if (typeof body.projectId !== 'string' || !/^[A-Za-z0-9_-]+$/.test(body.projectId)) {
        return Response.json({ error: 'projectId 형식 오류' }, { status: 400 })
      }
      project = readProject(body.projectId)
      if (project) active = getActive(project)
    }

    const systemPrompt = buildSystemPrompt({ project, active })
    const messages: ChatMessage[] = [
      { role: 'system', content: systemPrompt },
      ...userMessages,
    ]

    return await ollamaChatStream({
      messages,
      signal: req.signal,
      systemPreview: systemPrompt,
    })
  } catch (err) {
    const msg = (err as Error).message ?? 'unknown'
    // ECONNREFUSED 등 — Ollama 미실행
    if (/ECONNREFUSED|fetch failed|ENOTFOUND/i.test(msg)) {
      return Response.json(
        { error: 'Ollama 가 실행 중이 아닙니다. `ollama serve` 후 다시 시도하세요.' },
        { status: 503 },
      )
    }
    console.error('chat route error:', err)
    return Response.json({ error: msg }, { status: 500 })
  }
}

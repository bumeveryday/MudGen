/**
 * 로컬 Ollama API 통신 헬퍼.
 * 기본 주소: http://localhost:11434
 *
 * 두 가지 인터페이스:
 *   - ollamaCall: 단일 요청 → 단일 응답 (audit 등 비스트리밍)
 *   - ollamaChatStream: OpenAI 호환 chat/completions SSE 스트리밍 (인앱 챗봇)
 */

const OLLAMA_GENERATE_URL = 'http://localhost:11434/api/generate'
export const OLLAMA_OPENAI_BASE = process.env.OLLAMA_BASE ?? 'http://localhost:11434/v1'
export const OLLAMA_CHAT_MODEL = process.env.OLLAMA_CHAT_MODEL ?? 'gemma4:e4b'

// ─── 비스트리밍 (audit 등) ─────────────────────────────────────

export interface OllamaCallArgs {
  model?: string
  prompt: string
  system?: string
}

export async function ollamaCall({
  model = 'gemma:4b', // 사용자의 환경에 맞는 모델명으로 수정 가능
  prompt,
  system,
}: OllamaCallArgs): Promise<string> {
  try {
    const res = await fetch(OLLAMA_GENERATE_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        prompt,
        system,
        stream: false,
        options: {
          temperature: 0.3,
        },
      }),
    })

    if (!res.ok) {
      throw new Error(`Ollama error: ${res.status}`)
    }

    const data = await res.json()
    return data.response ?? ''
  } catch (err) {
    console.error('[ollama] call failed:', err)
    return `[로컬 모델 호출 오류: ${(err as Error).message}]`
  }
}

// ─── 스트리밍 (인앱 챗봇) ──────────────────────────────────────

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant'
  content: string
}

export interface OllamaStreamArgs {
  messages: ChatMessage[]
  signal?: AbortSignal
  /** 디버그용 — 첫 SSE 이벤트로 system 프롬프트를 prepend (openrouter 패턴 일치). */
  systemPreview?: string
}

/**
 * OpenAI 호환 chat/completions 스트리밍.
 * 응답은 openrouter.ts 와 동일한 SSE 포맷이라 readOpenRouterStream 으로 그대로 읽을 수 있다.
 * Ollama 미실행 시 fetch 자체가 ECONNREFUSED 로 throw 한다 → 호출부에서 잡아 안내 메시지로 변환.
 */
export async function ollamaChatStream({
  messages,
  signal,
  systemPreview,
}: OllamaStreamArgs): Promise<Response> {
  const res = await fetch(`${OLLAMA_OPENAI_BASE}/chat/completions`, {
    method: 'POST',
    signal,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: OLLAMA_CHAT_MODEL,
      stream: true,
      messages,
    }),
  })

  if (!res.ok) {
    const errText = await res.text().catch(() => '')
    throw new Error(`Ollama ${res.status}: ${errText.slice(0, 200)}`)
  }

  const upstream = res.body!
  const encoder = new TextEncoder()

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      if (systemPreview) {
        const ev = `data: ${JSON.stringify({ kind: 'prompt', text: systemPreview })}\n\n`
        controller.enqueue(encoder.encode(ev))
      }
      const reader = upstream.getReader()
      try {
        while (true) {
          const { done, value } = await reader.read()
          if (done) break
          controller.enqueue(value)
        }
      } catch (e) {
        controller.error(e)
        return
      } finally {
        reader.releaseLock()
      }
      controller.close()
    },
    cancel(reason) {
      upstream.cancel(reason).catch(() => {})
    },
  })

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
    },
  })
}

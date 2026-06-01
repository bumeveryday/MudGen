/**
 * OpenRouter 생성 호출 공통 헬퍼.
 * 스트리밍은 SSE 형식 (text/event-stream) 그대로 client 로 파이프.
 * Anthropic SDK 사용 금지 — native fetch 전용.
 */

export const OPENROUTER_BASE = 'https://openrouter.ai/api/v1'
export const GENERATION_MODEL = 'google/gemini-2.5-flash'

export interface StreamArgs {
  prompt: string
  maxTokens: number
  signal?: AbortSignal
  title?: string
}

export async function openrouterStream({
  prompt,
  maxTokens,
  signal,
  title,
}: StreamArgs): Promise<Response> {
  const res = await fetch(`${OPENROUTER_BASE}/chat/completions`, {
    method: 'POST',
    signal,
    headers: {
      Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`,
      'Content-Type': 'application/json',
      'HTTP-Referer': 'http://localhost:3000',
      'X-Title': title ?? 'Murder Mystery Generator',
    },
    body: JSON.stringify({
      model: GENERATION_MODEL,
      stream: true,
      max_tokens: maxTokens,
      messages: [{ role: 'user', content: prompt }],
    }),
  })

  if (!res.ok) {
    const errText = await res.text().catch(() => '')
    throw new Error(`OpenRouter ${res.status}: ${errText.slice(0, 200)}`)
  }

  // 프롬프트를 SSE 첫 이벤트로 prepend. 이후 OpenRouter body 그대로 파이프.
  // 포맷: data: {"kind":"prompt","text":"..."}\n\n (빈 줄로 이벤트 구분)
  const upstream = res.body!
  const encoder = new TextEncoder()
  const promptEvent = `data: ${JSON.stringify({ kind: 'prompt', text: prompt })}\n\n`

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      controller.enqueue(encoder.encode(promptEvent))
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

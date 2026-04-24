/**
 * OpenRouter 생성 호출 공통 헬퍼.
 * 스트리밍은 SSE 형식 (text/event-stream) 그대로 client 로 파이프.
 * Anthropic SDK 사용 금지 — native fetch 전용.
 */

export const OPENROUTER_BASE = 'https://openrouter.ai/api/v1'
export const GENERATION_MODEL = 'anthropic/claude-3-5-sonnet-20241022'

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

  return new Response(res.body, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
    },
  })
}

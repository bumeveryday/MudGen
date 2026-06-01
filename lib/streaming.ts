/**
 * 클라이언트용 SSE 리더 — OpenRouter 스트리밍 응답을 텍스트로 누적.
 * onDelta(누적텍스트): 매 delta 마다 호출 (텍스트 전체를 그때그때 전달 — React state 용이).
 * onPrompt(text): 서버가 body 앞에 prepend한 {kind:'prompt'} 이벤트를 받았을 때 호출 (optional).
 */
export async function readOpenRouterStream(
  response: Response,
  onDelta: (fullText: string) => void,
  signal?: AbortSignal,
  onPrompt?: (text: string) => void,
): Promise<string> {
  if (!response.body) throw new Error('응답 body 없음')
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let full = ''
  let buffer = ''
  const abortHandler = () => reader.cancel().catch(() => {})
  signal?.addEventListener('abort', abortHandler)
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      const parts = buffer.split('\n')
      buffer = parts.pop() ?? ''
      for (const line of parts) {
        const trimmed = line.trim()
        if (!trimmed || trimmed === 'data: [DONE]' || !trimmed.startsWith('data: ')) continue
        try {
          const data = JSON.parse(trimmed.slice(6))
          if (data.kind === 'prompt' && typeof data.text === 'string') {
            onPrompt?.(data.text)
            continue
          }
          const txt = data.choices?.[0]?.delta?.content
          if (txt) {
            full += txt
            onDelta(full)
          }
        } catch (e) {
          console.warn('[sse] parse failed:', (e as Error).message, 'line:', trimmed.slice(0, 120))
        }
      }
    }
    // flush 남은 버퍼
    if (buffer.startsWith('data: ') && buffer !== 'data: [DONE]') {
      try {
        const data = JSON.parse(buffer.slice(6))
        if (data.kind === 'prompt' && typeof data.text === 'string') {
          onPrompt?.(data.text)
        } else {
          const txt = data.choices?.[0]?.delta?.content
          if (txt) { full += txt; onDelta(full) }
        }
      } catch (e) {
        console.warn('[sse] final buffer parse failed:', (e as Error).message)
      }
    }
  } finally {
    signal?.removeEventListener('abort', abortHandler)
    reader.releaseLock()
  }
  return full
}

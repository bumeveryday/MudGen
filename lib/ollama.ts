/**
 * 로컬 Ollama API 통신 헬퍼.
 * 기본 주소: http://localhost:11434
 */

const OLLAMA_BASE = 'http://localhost:11434/api/generate'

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
    const res = await fetch(OLLAMA_BASE, {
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

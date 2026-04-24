/**
 * Gemini API 직접 호출 헬퍼 (감사관 전용).
 * 모델: gemini-2.5-flash-lite (spec §11).
 */

const GEMINI_BASE =
  'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-lite:generateContent'

export interface GeminiCallArgs {
  systemPrompt?: string
  userPrompt: string
  maxTokens?: number
  timeoutMs?: number
}

export async function geminiCall({
  systemPrompt,
  userPrompt,
  maxTokens = 4000,
  timeoutMs = 45_000,
}: GeminiCallArgs): Promise<string> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const body: Record<string, unknown> = {
      contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
      generationConfig: { maxOutputTokens: maxTokens, temperature: 0.3 },
    }
    if (systemPrompt) {
      body.systemInstruction = { parts: [{ text: systemPrompt }] }
    }
    const res = await fetch(`${GEMINI_BASE}?key=${process.env.GEMINI_API_KEY}`, {
      method: 'POST',
      signal: controller.signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    if (!res.ok) {
      const errText = await res.text().catch(() => '')
      console.error(`[gemini] ${res.status}`, errText.slice(0, 500))
      return `[Gemini ${res.status}: ${errText.slice(0, 200)}]`
    }
    const data = await res.json()
    return data.candidates?.[0]?.content?.parts?.[0]?.text ?? ''
  } catch (e) {
    if ((e as Error).name === 'AbortError') return '[타임아웃]'
    return `[오류: ${(e as Error).message}]`
  } finally {
    clearTimeout(timer)
  }
}

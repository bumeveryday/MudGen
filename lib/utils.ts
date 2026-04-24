export function parseJSON<T>(text: string): T | null {
  try {
    const cleaned = text
      .replace(/^```(?:json)?\s*/m, '')
      .replace(/\s*```\s*$/m, '')
      .trim()
    return JSON.parse(cleaned) as T
  } catch (e1) {
    const jsonMatch = text.match(/(\{[\s\S]*\}|\[[\s\S]*\])/)
    if (jsonMatch) {
      try {
        return JSON.parse(jsonMatch[0]) as T
      } catch (e2) {
        console.error('[parseJSON] extract failed:', (e2 as Error).message, 'head:', text.slice(0, 120))
        return null
      }
    }
    console.error('[parseJSON] clean failed:', (e1 as Error).message, 'head:', text.slice(0, 120))
    return null
  }
}

export function parseJSON<T>(text: string): T | null {
  const dump = (label: string, err: Error) => {
    const len = text.length
    const head = text.slice(0, 400)
    const tail = text.slice(-400)
    console.group(`[parseJSON] ${label} (len=${len})`)
    console.error('error:', err.message)
    console.error('HEAD (first 400):\n' + head)
    console.error('TAIL (last 400):\n' + tail)
    // 길면 전문도 따로 — 브라우저 콘솔에서 확장 가능
    if (len > 800) console.error('FULL TEXT:\n' + text)
    console.groupEnd()
  }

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
        dump('extract failed', e2 as Error)
        return null
      }
    }
    dump('clean failed (no { or [ found)', e1 as Error)
    return null
  }
}

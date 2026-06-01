import { createHash } from 'crypto'

// 객체 키 순서와 무관한 프로베넌스 해시.
// JSON.stringify 는 객체 키 순서를 유지하므로, 결정론 직렬화를 위해 키 재정렬.

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) {
    return '[' + value.map(stableStringify).join(',') + ']'
  }
  const keys = Object.keys(value as Record<string, unknown>).sort()
  const parts = keys.map(k => {
    const v = (value as Record<string, unknown>)[k]
    return JSON.stringify(k) + ':' + stableStringify(v)
  })
  return '{' + parts.join(',') + '}'
}

// 주어진 객체의 SHA-256 해시 (16자 short hex).
// id/hash/createdAt/updatedAt 같은 메타 필드는 해시 계산에서 제외해야 프로베넌스 의미가 유지됨.
// trickSketch/keyRelations 도 작가 메모 (재생성 가드용) — atom 변경 없이 메모만 고쳐도
// 하위 층(cards) 이 stale 되면 안 되므로 제외.
const HASH_EXCLUDE = new Set([
  'id', 'hash', 'createdAt', 'updatedAt', 'note',
  'trickSketch', 'keyRelations',
])

function stripMeta<T>(obj: T): unknown {
  if (obj === null || typeof obj !== 'object') return obj
  if (Array.isArray(obj)) return obj.map(stripMeta)
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    if (HASH_EXCLUDE.has(k)) continue
    out[k] = stripMeta(v)
  }
  return out
}

export function computeHash(obj: unknown): string {
  const serialized = stableStringify(stripMeta(obj))
  return createHash('sha256').update(serialized).digest('hex').slice(0, 16)
}

export function genId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`
}

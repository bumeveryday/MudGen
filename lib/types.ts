// ─────────────────────────────────────────────────────────────
// 재설계 v2 타입 — spec.md §3 구현
// 기존 lib/types.ts 는 v1 호환으로 유지. v2 완성 후 rename.
// ─────────────────────────────────────────────────────────────

// ─── Layer 1: Hook ─────────────────────────────────────────────

export type Genre = 'modern' | 'fantasy'
export type Mood = 'comic' | 'serious' | 'dark'
export type Priority = 'deduction' | 'roleplay' | 'balanced'
export type PlayerCount = 4 | 5 | 6

export interface Hook {
  id: string
  hash: string
  createdAt: string

  prose: string
  setting: string
  genre: Genre
  mood: Mood
  playerCount: PlayerCount
  priority: Priority

  trickSketch?: string
  keyRelations?: string
}

// ─── Layer 2: Graph — Atoms (Slot + Fact) + 등장인물 ─────────

export type AtomKind = 'truth' | 'secret'
export type AtomStatus = 'slot' | 'fact'
export type AtomOrigin = 'author' | 'llm-suggested' | 'author-edited-llm'

export interface Atom {
  id: string
  kind: AtomKind
  status: AtomStatus
  owner?: string                   // secret 이면 캐릭터 이름
  slotLabel: string                // "살인 동기" / "C 의 비밀"
  fact?: string                    // status === 'fact' 시 사실 골자
  origin: AtomOrigin
}

export interface NpcCharacter {
  name: string
  role: string
  description: string
  knowledge: string                // GM 전용
}

export interface Graph {
  id: string
  hash: string
  hookHash: string                 // 상위 층 프로베넌스
  createdAt: string

  atoms: Atom[]

  playerNames: string[]            // 용의자 (플레이어 캐릭터)
  victim: { name: string; job: string; description: string }
  npcs: NpcCharacter[]

  murderer: string                 // playerNames 중 하나
  synopsis: string
  containment: string              // 경찰 없이 자체 조사하는 이유
}

// ─── Layer 3: Cards ───────────────────────────────────────────

export type CardRole = 'direct' | 'corroborating' | 'misdirection'
export type CardTier = 1 | 2 | 3

export interface CardLink {
  atomId: string
  role: CardRole
  weight: number                   // 0..1
  basis: string                    // 작가 편집 대상
  unlockedBy?: string              // atomId — second-read 조건
}

export interface Card {
  id: string
  number: number
  surface: string
  title: string
  location: string
  tags: string[]
  tier: CardTier
  isPublic: boolean
  links: CardLink[]
  notesForGM: string
  relevantChar?: string
}

export interface Cards {
  id: string
  hash: string
  graphHash: string
  createdAt: string
  cards: Card[]
}

// ─── Layer 4: Characters — Narrative ──────────────────────────

export interface Secret {
  content: string
  points: number
  atomId: string                   // Layer 2 atom 역참조
}

export interface Goal {
  content: string
  points: number
}

export interface CharacterSheet {
  name: string
  job: string
  isMurderer: boolean
  background: string               // 1인칭 narrative — 과거·관계·압박
  dayOf: string                    // 당일 실제 행적
  relationships: string
  alibi: string
  secrets: Secret[]
  goals: Goal[]
  introduction: string
}

export interface Characters {
  id: string
  hash: string
  cardsHash: string
  createdAt: string
  sheets: CharacterSheet[]
}

// ─── 감사관 ────────────────────────────────────────────────────

export type AuditSeverity = 'blocking' | 'warning' | 'suggestion'
export type AuditorKind = 'timeline' | 'geography' | 'consistency' | 'misreading'

export interface AuditIssue {
  severity: AuditSeverity
  where: string                    // "card#7" / "character:C.dayOf" 등 위치 문자열
  reason: string
  // misreading 전용
  misreadAs?: string               // atomId
  confidence?: number              // 0..1
}

export interface AuditorResult {
  kind: AuditorKind
  issues: AuditIssue[]
  raw?: string                     // 원문 보관 (디버깅)
}

export interface AuditReport {
  targetLayer: 'cards' | 'characters'
  results: AuditorResult[]
  hasBlocking: boolean
  createdAt: string
}

// ─── 결정론 메트릭 ────────────────────────────────────────────

export interface MetricViolation {
  kind:
    | 'atom-path-below-2'
    | 'unlock-cycle'
    | 'orphan-card'
    | 'direct-solo-ratio'
    | 'card-link-count-out-of-range'
    | 'character-monopoly'
    | 'card-redundant'
    | 'second-read-below-min'
    | 'unlock-chain-too-long'
  severity: 'hard' | 'warning'
  detail: string
  targetIds: string[]              // 관련 atom/card id 리스트
}

export interface MetricReport {
  hardViolations: MetricViolation[]
  warnings: MetricViolation[]
  summary: {
    atomCount: number
    cardCount: number
    orphanCardCount: number
    secondReadCardCount: number
    directSoloRatio: number
  }
}

// ─── 프로젝트 히스토리 ────────────────────────────────────────

export interface ScenarioProject {
  id: string
  title: string
  createdAt: string
  updatedAt: string

  hook: Hook

  graphHistory: Graph[]            // 최근 5개
  cardsHistory: Cards[]
  charactersHistory: Characters[]

  activeGraphId: string | null     // 초안 전엔 null
  activeCardsId: string | null
  activeCharactersId: string | null
}

export interface ProjectMeta {
  id: string
  title: string
  updatedAt: string
  graphCount: number
  cardsCount: number
  charactersCount: number
}

// ─── UI 단계 ──────────────────────────────────────────────────

export type GenerationStepV2 =
  | 'hook'
  | 'graph'
  | 'cards'
  | 'characters'
  | 'download'

export const HISTORY_LIMIT = 5

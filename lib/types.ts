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
}

// ─── Layer 2: Graph — Atoms (Slot + Fact) + 등장인물 ─────────

export type AtomKind = 'truth' | 'secret'
export type AtomStatus = 'slot' | 'fact'
export type AtomOrigin = 'author' | 'llm-suggested' | 'author-edited-llm'

// 추리 동학상 atom 의 층위 — 단서 분배 전략에 영향.
//   표층: 누구나 쉽게 알 수 있는 진입점 (현장의 명백한 단서). 단서 많아도 됨 (3+).
//   중층: 두어 단서 조합으로 도달. 캐릭터별 비밀·관계 균열·가짜 알리바이. 단서 2~3개.
//   비밀: 사건의 *왜* — 범인의 진짜 동기, 피해자가 숨긴 비밀. 카타르시스 갈래 1.
//   트릭: 사건의 *어떻게* — 살해 방법·기회·물리 메커니즘. 카타르시스 갈래 2.
export type AtomLayer = '표층' | '중층' | '비밀' | '트릭'

export interface Atom {
  id: string
  kind: AtomKind
  status: AtomStatus
  owner?: string                   // secret 이면 캐릭터 이름
  slotLabel: string                // "살인 동기" / "C 의 비밀"
  fact?: string                    // status === 'fact' 시 사실 골자
  origin: AtomOrigin
  layer: AtomLayer                 // 추리 동학 층위 (2026-04-26 추가)
}

export interface NpcCharacter {
  name: string
  role: string
  description: string
  knowledge: string                // GM 전용
}

// 범인의 동기 아크 — 시간순 내부 변화 (믿음·자기서사의 변형)
// 외부 사건이 아닌 *그 사람 안의 풍경* 의 단계화. atom 과 결합.
export type MurdererArcKind =
  | 'belief'           // 평생 믿어온 자기 서사
  | 'crack'            // 그 믿음에 균열을 낸 사건
  | 'rationalization'  // 자기 정당화 논리 형성
  | 'threshold'        // "여기서 더는 못 가" 의 임계점
  | 'decision'         // 살인 결심
  | 'aftermath'        // 사후 처리·심리

export interface MurdererArcStep {
  stage: number                    // 1..N
  kind: MurdererArcKind
  description: string              // 1~3문장 — 내면 변화 위주 서술
  atomIds: string[]                // 이 단계와 인과 결합된 atom (truth/secret)
}

// 동기 아크의 결정적 단계 중 *관찰 가능한 과거 사건*.
// 다른 인물들이 부분 목격한 단면이 카드·증언으로 분배됨.
export interface PartialWitness {
  name: string                     // playerNames 중 하나 (범인 본인은 제외 권장)
  knows: string                    // 이 인물이 *어떤 단면만* 알고 있는지 — "보았다/들었다/짐작한다"
  asMisreading?: boolean           // 이 인물이 단면을 *오해* 한 경우 true (추리의 노이즈)
}

export interface PastEvent {
  id: string                       // graph 내 고유. 카드/character witness 참조용
  when: string                     // "5년 전 봄", "사건 3개월 전" 같은 자연어 시점
  where: string                    // 장소
  summary: string                  // 사건 요약 2~3문장
  traces: string[]                 // 남은 흔적 — "주고받은 편지", "옛 사진", "병원 기록" 등
  partialWitnesses: PartialWitness[]
  arcStage: number                 // murdererArc 의 어느 stage 와 결합되는지
}

// ─── Layer 2.2: 추론 엣지 (F∧F→D) — 2026-06-04 추가 ──────────────
// atom 사이의 추론 의존성. atom 에 필드 박지 않고 (graph.ts:60 경고) Graph 에 별도 배열로 둠.
// conclusion/inputs 는 atom.id 를 *느슨하게* 참조 — 미래 typed-node 전환 시 node-id 로 생존.
// 1차 증분(2026-06-04): 작가 수작업 생성. LLM 2차 패스 제안은 후속 증분.
export interface Inference {
  id: string
  conclusion: string               // atomId — 이 결론이
  inputs: string[]                 // atomId[] — 이들로부터 도출됨
  gate: 'and' | 'or'               // and: 전부 필요 / or: 하나면 충분
  basis: string                    // 왜 이들이 결론을 강제하나 (의미 판단 = 작가 소유)
}

export interface Graph {
  id: string
  hash: string
  hookHash: string                 // 상위 층 프로베넌스
  createdAt: string
  note?: string                    // 작가 메모 (버전 식별용)

  atoms: Atom[]
  inferences?: Inference[]         // 추론 엣지 (F∧F→D, 2026-06-04). 구버전 graph 엔 없음 → 빈 그래프 취급.

  playerNames: string[]            // 용의자 (플레이어 캐릭터)
  victim: { name: string; job: string; description: string }
  npcs: NpcCharacter[]

  murderer: string                 // playerNames 중 하나
  synopsis: string
  containment: string              // 경찰 없이 자체 조사하는 이유

  // ── 동기 아크 + 과거 사건 (F 처방, 2026-04-26 추가) ──
  murdererArc: MurdererArcStep[]   // 범인이 살인까지 가는 시간순 5~7단계
  pastEvents: PastEvent[]          // 관찰 가능한 과거 사건 2~3개 — arc 의 결정적 단계 중 일부

  // ── 작가 통합 메모 / 재생성 가드 (2026-04-26: Hook 에서 이동) ──
  // Graph 가 SoT. 이 두 필드는 atom 단위로 분해되기 전 작가의 *통합 의도* 메모.
  // Graph 재생성 시 priorDraft.trickSketch / keyRelations 가 LLM 가드로 들어감.
  // hash 에서 제외 (HASH_EXCLUDE) — 메모 수정이 cards stale 트리거 안 함.
  trickSketch?: string             // 살인 트릭의 자유 서술 통합 메모
  keyRelations?: string            // 인물 관계 압력의 자유 서술 통합 메모
}

// ─── Layer 2.5: Cards Skeleton (Pass 1 — 과잉 생성, 작가가 클러스터) ───

// 카드 본문(surface) 작성 전, atom 별 후보 단서 주제만 과잉 생성하는 중간 단계.
// 작가가 이 목록을 직접 보고 비슷한 entry 를 병합/삭제/이름변경 후 Pass 2 로 넘김.
//   - 1 entry = (잠재적으로) 1 카드. 작가가 합치면 unlockedBy second-read 카드가 됨.
//   - LLM 은 surface/location 본문 등 표면을 작성하지 않음 — Pass 2 의 일.
export interface CardSkeletonEntry {
  id: string                       // ent_xxx
  atomIds: string[]                // 이 entry 가 커버할 atom (1~3)
  topic: string                    // 1줄 주제 — "차고 뒷문 안쪽에서 열림 + 240mm 발자국"
  anchor: string                   // 발견 위치/시점 1줄 — "범행 현장 차고 / 당일 22:10"
  layerHint?: AtomLayer            // 이 entry 가 가리키는 atom 의 추리 층위 추정
  source: 'present' | 'past'       // 당일 현장 vs 과거 흔적
  pastEventId?: string             // source=past 일 때 어떤 pastEvent 의 trace 인지
}

export interface CardsSkeleton {
  id: string
  hash: string
  graphHash: string
  createdAt: string
  note?: string
  entries: CardSkeletonEntry[]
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
  note?: string                    // 작가 메모 (버전 식별용)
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
  note?: string                    // 작가 메모 (버전 식별용)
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
    | 'inference-cycle'
    | 'inference-unreachable'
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
  | 'cardsSkeleton'
  | 'cards'
  | 'characters'
  | 'download'

export const HISTORY_LIMIT = 5

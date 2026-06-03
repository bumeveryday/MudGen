import type { Atom, Card, Inference, MetricReport, MetricViolation } from '../types'

/**
 * spec.md §6 결정론 검증기.
 * 입력: 현재 Graph atoms + Cards + 캐릭터 수·범인.
 * 출력: hard/warning 위반 리스트 + summary.
 *
 * 모든 함수는 순수. I/O·예외·시간 사이드이펙트 없음.
 */

export interface MetricInput {
  atoms: Atom[]
  cards: Card[]
  playerNames: string[]
  murderer: string
  inferences?: Inference[]         // 추론 엣지 (2026-06-04). 없으면 추론 체크 skip (구버전 호환).
}

// 링크가 "기본 그래프"에 포함되는지 — second-read 링크는 제외.
function isBaseLink(unlockedBy: string | undefined): boolean {
  return !unlockedBy
}

function cardsCoveringAtom(atomId: string, cards: Card[], includeUnlocked = false): Card[] {
  return cards.filter(c =>
    c.links.some(l => l.atomId === atomId && (includeUnlocked || isBaseLink(l.unlockedBy))),
  )
}

function uniqueAtomIdsOnCard(card: Card): string[] {
  return Array.from(new Set(card.links.map(l => l.atomId)))
}

function cardHasRole(card: Card, atomId: string, role: Card['links'][number]['role']): boolean {
  return card.links.some(l => l.atomId === atomId && l.role === role)
}

// ─── Hard 제약 ─────────────────────────────────────────────────

// 1) atom 당 독립 경로 ≥ 2 (unlockedBy 없는 링크 기준)
function checkAtomPathBelow2(atoms: Atom[], cards: Card[]): MetricViolation[] {
  const out: MetricViolation[] = []
  for (const a of atoms) {
    const covering = cardsCoveringAtom(a.id, cards, false)
    if (covering.length < 2) {
      out.push({
        kind: 'atom-path-below-2',
        severity: 'hard',
        detail: `atom "${a.slotLabel}" 을 가리키는 기본(unlocked) 링크 카드 수=${covering.length} (<2)`,
        targetIds: [a.id],
      })
    }
  }
  return out
}

// 2) unlock 사이클 검출
// 그래프 정의: 노드=atom. 엣지 A→B = "atom A 가 공개되면 B 에 대한 링크가 새로 활성화되는 카드가 존재".
// 즉 어떤 카드의 link 에 atomId=B 이고 unlockedBy=A 이면 A→B 엣지.
// 이 엣지 그래프에 cycle 이 있으면 위반.
function checkUnlockCycle(cards: Card[]): MetricViolation[] {
  const edges = new Map<string, Set<string>>() // from atom → set of to atoms
  for (const c of cards) {
    for (const l of c.links) {
      if (l.unlockedBy) {
        if (!edges.has(l.unlockedBy)) edges.set(l.unlockedBy, new Set())
        edges.get(l.unlockedBy)!.add(l.atomId)
      }
    }
  }
  // DFS cycle detection
  const WHITE = 0, GRAY = 1, BLACK = 2
  const color = new Map<string, number>()
  const cycles: string[][] = []

  function visit(node: string, stack: string[]): void {
    if (color.get(node) === GRAY) {
      // 사이클 발견 — stack 에서 node 위치부터 기록
      const idx = stack.indexOf(node)
      cycles.push(stack.slice(idx).concat(node))
      return
    }
    if (color.get(node) === BLACK) return
    color.set(node, GRAY)
    stack.push(node)
    const next = edges.get(node)
    if (next) for (const nxt of next) visit(nxt, stack)
    stack.pop()
    color.set(node, BLACK)
  }

  for (const node of edges.keys()) {
    if ((color.get(node) ?? WHITE) === WHITE) visit(node, [])
  }

  if (cycles.length === 0) return []
  return [{
    kind: 'unlock-cycle',
    severity: 'hard',
    detail: `unlock 사이클 ${cycles.length}건 검출: ${cycles.map(c => c.join('→')).join(' | ')}`,
    targetIds: Array.from(new Set(cycles.flat())),
  }]
}

// 3) 고아 카드 — links 비어있거나 모든 atomId 가 atoms 에 없음
function checkOrphanCard(atoms: Atom[], cards: Card[]): MetricViolation[] {
  const atomIds = new Set(atoms.map(a => a.id))
  const out: MetricViolation[] = []
  for (const c of cards) {
    if (c.links.length === 0) {
      out.push({
        kind: 'orphan-card',
        severity: 'hard',
        detail: `카드 #${c.number} "${c.title}" 에 링크 없음`,
        targetIds: [c.id],
      })
      continue
    }
    const hasValid = c.links.some(l => atomIds.has(l.atomId))
    if (!hasValid) {
      out.push({
        kind: 'orphan-card',
        severity: 'hard',
        detail: `카드 #${c.number} "${c.title}" 의 모든 링크가 존재하지 않는 atom 을 가리킴`,
        targetIds: [c.id],
      })
    }
  }
  return out
}

// ─── Warning 지표 ──────────────────────────────────────────────

// direct 단독 해결 atom 비율
function computeDirectSoloRatio(atoms: Atom[], cards: Card[]): number {
  if (atoms.length === 0) return 0
  let soloCount = 0
  for (const a of atoms) {
    const directCards = cards.filter(c => cardHasRole(c, a.id, 'direct'))
    const otherRoleCards = cards.filter(c =>
      c.links.some(l => l.atomId === a.id && l.role !== 'direct'),
    )
    if (directCards.length === 1 && otherRoleCards.length === 0) soloCount++
  }
  return soloCount / atoms.length
}

function checkDirectSoloRatio(atoms: Atom[], cards: Card[]): MetricViolation[] {
  const ratio = computeDirectSoloRatio(atoms, cards)
  if (ratio <= 0.30) return []
  const pct = Math.round(ratio * 100)
  return [{
    kind: 'direct-solo-ratio',
    severity: 'warning',
    detail: `direct 단독 해결 atom 비율 ${pct}% (>30%). 경로가 많은 편이 추리 회복력에 유리.`,
    targetIds: [],
  }]
}

// 카드별 linked atom 수 평균
function checkCardLinkCountRange(cards: Card[]): MetricViolation[] {
  if (cards.length === 0) return []
  const counts = cards.map(c => uniqueAtomIdsOnCard(c).length)
  const avg = counts.reduce((s, n) => s + n, 0) / counts.length
  if (avg >= 1.5 && avg <= 2.5) return []
  return [{
    kind: 'card-link-count-out-of-range',
    severity: 'warning',
    detail: `카드당 평균 link atom 수 ${avg.toFixed(2)} (권장 1.5~2.5)`,
    targetIds: [],
  }]
}

// 캐릭터별 독점 크리티컬 atom (범인 제외)
function checkCharacterMonopoly(atoms: Atom[], cards: Card[], murderer: string): MetricViolation[] {
  const critical = atoms.filter(a => cards.filter(c => cardHasRole(c, a.id, 'direct')).length === 1)
  const byOwner = new Map<string, Atom[]>()
  for (const a of critical) {
    if (!a.owner) continue
    if (!byOwner.has(a.owner)) byOwner.set(a.owner, [])
    byOwner.get(a.owner)!.push(a)
  }
  const out: MetricViolation[] = []
  for (const [owner, list] of byOwner) {
    if (owner === murderer) continue
    if (list.length >= 2) {
      out.push({
        kind: 'character-monopoly',
        severity: 'warning',
        detail: `${owner} 가 크리티컬 atom ${list.length}개 독점 (범인 제외 기준 ≤1 권장)`,
        targetIds: list.map(a => a.id),
      })
    }
  }
  return out
}

// 카드 미약도 — 제거해도 어떤 atom 도 커버리지에서 탈락하지 않는 카드
function checkCardRedundant(atoms: Atom[], cards: Card[]): MetricViolation[] {
  const out: MetricViolation[] = []
  for (const c of cards) {
    const others = cards.filter(cc => cc.id !== c.id)
    const breaks = atoms.some(a => {
      const coveredByC = cardsCoveringAtom(a.id, [c], false).length > 0
      if (!coveredByC) return false
      const coveredWithoutC = cardsCoveringAtom(a.id, others, false).length > 0
      return !coveredWithoutC
    })
    if (!breaks && c.links.length > 0) {
      out.push({
        kind: 'card-redundant',
        severity: 'warning',
        detail: `카드 #${c.number} "${c.title}" 제거해도 모든 atom 커버리지가 유지됨 → 기여도 낮음`,
        targetIds: [c.id],
      })
    }
  }
  return out
}

// second-read 카드 수 최소치
function checkSecondReadMin(cards: Card[], playerCount: number): MetricViolation[] {
  const srCards = cards.filter(c => c.links.some(l => l.unlockedBy))
  if (srCards.length >= playerCount) return []
  return [{
    kind: 'second-read-below-min',
    severity: 'warning',
    detail: `second-read 카드 수 ${srCards.length} (min ${playerCount}: 캐릭터당 1장 기본)`,
    targetIds: srCards.map(c => c.id),
  }]
}

// unlock chain 깊이 — 단일 atom 공개로 3장 이상 연쇄 unlock
function checkUnlockChainLength(cards: Card[]): MetricViolation[] {
  const byUnlockAtom = new Map<string, string[]>() // atomId → cardIds unlocked
  for (const c of cards) {
    for (const l of c.links) {
      if (l.unlockedBy) {
        if (!byUnlockAtom.has(l.unlockedBy)) byUnlockAtom.set(l.unlockedBy, [])
        byUnlockAtom.get(l.unlockedBy)!.push(c.id)
      }
    }
  }
  const out: MetricViolation[] = []
  for (const [atomId, cardIds] of byUnlockAtom) {
    const uniq = Array.from(new Set(cardIds))
    if (uniq.length >= 3) {
      out.push({
        kind: 'unlock-chain-too-long',
        severity: 'warning',
        detail: `atom ${atomId} 공개로 ${uniq.length}장이 동시 unlock (연쇄 ≥3: 밸런스 확인 필요)`,
        targetIds: [atomId, ...uniq],
      })
    }
  }
  return out
}

// ─── 추론 엣지 검증 (F∧F→D, 2026-06-04 추가) ──────────────────
// 그래프 단계(카드 없음)에서 GraphReview 가 직접 호출. computeMetrics 에도 등록(있으면).

// 추론 의존성 사이클 = 순환논증. 노드=atomId, 엣지 conclusion→input ("C 도출에 I 필요").
// 이 "필요" 그래프에 사이클이 있으면 A→…→A 순환. checkUnlockCycle 의 DFS 패턴 재활용.
export function checkInferenceCycle(inferences: Inference[]): MetricViolation[] {
  const edges = new Map<string, Set<string>>() // conclusion → inputs
  for (const inf of inferences) {
    if (!edges.has(inf.conclusion)) edges.set(inf.conclusion, new Set())
    for (const i of inf.inputs) edges.get(inf.conclusion)!.add(i)
  }
  const WHITE = 0, GRAY = 1, BLACK = 2
  const color = new Map<string, number>()
  const cycles: string[][] = []

  function visit(node: string, stack: string[]): void {
    if (color.get(node) === GRAY) {
      const idx = stack.indexOf(node)
      cycles.push(stack.slice(idx).concat(node))
      return
    }
    if (color.get(node) === BLACK) return
    color.set(node, GRAY)
    stack.push(node)
    const next = edges.get(node)
    if (next) for (const nxt of next) visit(nxt, stack)
    stack.pop()
    color.set(node, BLACK)
  }

  for (const node of edges.keys()) {
    if ((color.get(node) ?? WHITE) === WHITE) visit(node, [])
  }

  if (cycles.length === 0) return []
  return [{
    kind: 'inference-cycle',
    severity: 'hard',
    detail: `추론 순환(순환논증) ${cycles.length}건: ${cycles.map(c => c.join('→')).join(' | ')}`,
    targetIds: Array.from(new Set(cycles.flat())),
  }]
}

// 추론 well-formedness — dangling 참조 / 빈 inputs / 자기참조. 깨지면 결론 도달 불가.
// (단서 기반 *완전* 도달성은 카드층 필요 → 후속 증분. 여기선 그래프 자체 정합만.)
export function checkInferenceWellFormed(atoms: Atom[], inferences: Inference[]): MetricViolation[] {
  const atomIds = new Set(atoms.map(a => a.id))
  const out: MetricViolation[] = []
  for (const inf of inferences) {
    const problems: string[] = []
    if (inf.inputs.length === 0) problems.push('input 없음')
    if (!atomIds.has(inf.conclusion)) problems.push(`결론 atom(${inf.conclusion}) 이 존재하지 않음`)
    const missing = inf.inputs.filter(i => !atomIds.has(i))
    if (missing.length) problems.push(`input atom 없음: ${missing.join(', ')}`)
    if (inf.inputs.includes(inf.conclusion)) problems.push('결론이 자기 자신을 input 으로 가짐')
    if (problems.length) {
      out.push({
        kind: 'inference-unreachable',
        severity: 'hard',
        detail: `추론 "${inf.id}" 결함 — ${problems.join(' / ')}`,
        targetIds: Array.from(new Set([inf.conclusion, ...inf.inputs].filter(Boolean))),
      })
    }
  }
  return out
}

// ─── 공개 API ──────────────────────────────────────────────────

export function computeMetrics(input: MetricInput): MetricReport {
  const { atoms, cards, playerNames, murderer } = input

  const inferences = input.inferences ?? []
  const hardViolations: MetricViolation[] = [
    ...checkAtomPathBelow2(atoms, cards),
    ...checkUnlockCycle(cards),
    ...checkOrphanCard(atoms, cards),
    ...checkInferenceCycle(inferences),
    ...checkInferenceWellFormed(atoms, inferences),
  ]

  const warnings: MetricViolation[] = [
    ...checkDirectSoloRatio(atoms, cards),
    ...checkCardLinkCountRange(cards),
    ...checkCharacterMonopoly(atoms, cards, murderer),
    ...checkCardRedundant(atoms, cards),
    ...checkSecondReadMin(cards, playerNames.length),
    ...checkUnlockChainLength(cards),
  ]

  const orphanCardCount = cards.filter(c =>
    c.links.length === 0 || !c.links.some(l => atoms.some(a => a.id === l.atomId)),
  ).length
  const secondReadCardCount = cards.filter(c => c.links.some(l => l.unlockedBy)).length

  return {
    hardViolations,
    warnings,
    summary: {
      atomCount: atoms.length,
      cardCount: cards.length,
      orphanCardCount,
      secondReadCardCount,
      directSoloRatio: computeDirectSoloRatio(atoms, cards),
    },
  }
}

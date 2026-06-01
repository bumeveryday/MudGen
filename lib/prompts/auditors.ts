import type { Hook, Graph, Card, CharacterSheet, AuditorKind } from '../types'

/**
 * 감사관 4종 프롬프트 (spec.md §5).
 * 각 감사관은 관점별로 모순·의심 지점을 JSON 으로 반환.
 *
 *   timeline     — 시간·동선 모순
 *   geography    — 공간·거리·물리적 타당성
 *   consistency  — 직업·말투·외모·지식 범위 일관성
 *   misreading   — 카드 본문이 의도와 다르게 읽힐 여지 (cards 단계 한정)
 *
 * 출력 JSON 스키마는 전 감사관 공통:
 *   { issues: [{ severity, where, reason, misreadAs?, confidence? }] }
 *
 * 호출 모델: gemini-2.5-flash-lite (Gemini API 직접)
 */

type AuditTarget = 'cards' | 'characters'

function summarizeHook(hook: Hook): string {
  return [
    `시대·장소: ${hook.setting}`,
    `장르/톤: ${hook.genre}/${hook.mood}`,
    `플레이어 수: ${hook.playerCount}`,
    `산문 치료서:\n${hook.prose}`,
  ].filter(Boolean).join('\n')
}

function summarizeGraph(graph: Graph): string {
  const atomLines = graph.atoms.map((a, i) =>
    `  [A${i + 1}] id=${a.id} ${a.kind}${a.owner ? ` (owner=${a.owner})` : ''} · ${a.slotLabel} · ${a.fact ?? ''}`,
  ).join('\n')
  const npcLines = graph.npcs.map(n => `  - ${n.name} (${n.role}): ${n.description}`).join('\n')
  return [
    `용의자: ${graph.playerNames.join(', ')}`,
    `범인(GM only): ${graph.murderer}`,
    `피해자: ${graph.victim.name} (${graph.victim.job}) — ${graph.victim.description}`,
    `NPC:\n${npcLines || '  (없음)'}`,
    `시놉시스: ${graph.synopsis}`,
    `차단 사유: ${graph.containment}`,
    graph.trickSketch ? `\n트릭 요약(작가 메모): ${graph.trickSketch}` : '',
    graph.keyRelations ? `관계 압력(작가 메모): ${graph.keyRelations}` : '',
    `\nAtoms:\n${atomLines}`,
  ].filter(Boolean).join('\n')
}

function summarizeCards(cards: Card[]): string {
  return cards.map(c => {
    const linkLines = c.links.map(l =>
      `    · atom=${l.atomId} role=${l.role} weight=${l.weight}${l.unlockedBy ? ` unlockedBy=${l.unlockedBy}` : ''}\n      basis: ${l.basis}`,
    ).join('\n')
    return `[카드 #${c.number}] ${c.title} @ ${c.location} (tier ${c.tier}, ${c.isPublic ? 'public' : 'private'})
  surface: ${c.surface}
  notesForGM: ${c.notesForGM}
  links:
${linkLines}`
  }).join('\n\n')
}

function summarizeCharacters(sheets: CharacterSheet[]): string {
  return sheets.map(s => {
    const secrets = s.secrets.map(sc => `    - (atom:${sc.atomId}, ${sc.points}pt) ${sc.content}`).join('\n')
    const goals = s.goals.map(g => `    - (${g.points}pt) ${g.content}`).join('\n')
    return `[${s.name}] ${s.job}${s.isMurderer ? ' ★범인★' : ''}
  소개: ${s.introduction}
  배경: ${s.background}
  당일 행적: ${s.dayOf}
  관계: ${s.relationships}
  알리바이: ${s.alibi}
  비밀:
${secrets || '    (없음)'}
  목표:
${goals || '    (없음)'}`
  }).join('\n\n')
}

const JSON_OUTPUT_RULE = `
## 출력 형식

반드시 아래 JSON 한 덩어리. 설명·마크다운·주석 금지.

\`\`\`json
{
  "issues": [
    {
      "severity": "blocking" | "warning" | "suggestion",
      "where": "card#3 | character:홍길동.dayOf | atom:A4 | overall",
      "reason": "구체적 모순/의심 지점을 1~3문장 한국어로"
    }
  ]
}
\`\`\`

- severity 기준:
  - blocking: 플레이어가 모순을 즉시 알아챌 수준. 반드시 수정.
  - warning: 실플레이 중 어색함 유발 가능.
  - suggestion: 개선 여지.
- 문제가 없으면 \`{"issues": []}\` 를 반환하라.`

// ── Timeline ────────────────────────────────────────────────────

export function buildTimelineAudit(
  target: AuditTarget,
  hook: Hook,
  graph: Graph,
  cards: Card[],
  sheets?: CharacterSheet[],
): string {
  const payload = target === 'cards'
    ? `## 검토 대상: Cards\n\n${summarizeCards(cards)}`
    : `## 검토 대상: Characters\n\n${summarizeCharacters(sheets ?? [])}\n\n## 참고 (확정): Cards\n\n${summarizeCards(cards)}`
  return `너는 머더 미스터리 시나리오의 **시간선 감사관**이다. 전체 자료를 읽고 **시간·동선상 모순** 만 찾아 JSON 으로 반환하라.

## 참고: Hook
${summarizeHook(hook)}

## 참고: Graph
${summarizeGraph(graph)}

${payload}

## 네가 찾는 것 (이것만)

- 사건 당일 시각 모순: 같은 인물이 서로 멀리 떨어진 두 장소에 동시각 등장
- 순서 모순: "A 를 본 후 B 를 했다" 가 다른 곳에서 반대로 서술
- 물리 소요 시간 초과: 차로 30분 거리를 10분에 이동
- 시계·해질녘·식사 등 시간 앵커 모순
- 사건 발생·발견 타이밍과 용의자 동선의 충돌

## 금지

- 공간 상세(건물 구조·거리)는 지리 감사관 담당 — 시간과 직접 엮인 것만 지적
- 문체·분위기 코멘트 금지
${JSON_OUTPUT_RULE}`
}

// ── Geography ──────────────────────────────────────────────────

export function buildGeographyAudit(
  target: AuditTarget,
  hook: Hook,
  graph: Graph,
  cards: Card[],
  sheets?: CharacterSheet[],
): string {
  const payload = target === 'cards'
    ? `## 검토 대상: Cards\n\n${summarizeCards(cards)}`
    : `## 검토 대상: Characters\n\n${summarizeCharacters(sheets ?? [])}\n\n## 참고 (확정): Cards\n\n${summarizeCards(cards)}`
  return `너는 **공간·지리 감사관**이다. 건물 구조·장소 배치·물리적 가능성만 본다.

## 참고: Hook
${summarizeHook(hook)}

## 참고: Graph
${summarizeGraph(graph)}

${payload}

## 네가 찾는 것

- 같은 건물 내 장소들의 배치가 서로 모순 (A 호 옆이 B 호인데 다른 곳에선 C 호 옆)
- 거리·접근성 비현실: 소음이 닿는 거리, 이동 동선, 시야선
- 물리적 불가능: 자물쇠 안에서 채워졌는데 밖에서 잠긴 흔적, 창문 너무 좁다 등
- 도구·증거의 물리적 존치 가능성 (예: 피가 묻은 옷을 두고 온 위치)

## 금지

- 시간 관련 모순은 시간선 감사관 담당
- 캐릭터 성격·대사 일관성은 일관성 감사관 담당
${JSON_OUTPUT_RULE}`
}

// ── Consistency ────────────────────────────────────────────────

export function buildConsistencyAudit(
  target: AuditTarget,
  hook: Hook,
  graph: Graph,
  cards: Card[],
  sheets?: CharacterSheet[],
): string {
  const payload = target === 'cards'
    ? `## 검토 대상: Cards\n\n${summarizeCards(cards)}`
    : `## 검토 대상: Characters\n\n${summarizeCharacters(sheets ?? [])}\n\n## 참고 (확정): Cards\n\n${summarizeCards(cards)}`
  return `너는 **캐릭터 일관성 감사관**이다. 직업 전문성·말투·외모·지식 범위가 시나리오 전반에서 자기일관적인지 검토한다.

## 참고: Hook
${summarizeHook(hook)}

## 참고: Graph
${summarizeGraph(graph)}

${payload}

## 네가 찾는 것

- 직업 전문성 붕괴: 의사 캐릭터가 전문 용어를 엉터리로, 법조인이 법령 오용
- 말투·어휘 변동: 같은 인물이 시트·카드 언급·대사에서 서로 다른 말투
- 외모·나이 모순: 다른 인물 시트에서 본인을 묘사한 설명이 자기 시트와 불일치
- 지식 범위 불일치: 몰라야 할 비밀을 타 인물 시트에서 이미 아는 것처럼 언급
- 용의자 이름·직업의 철자 흔들림

## 금지

- 시간·공간 모순은 각 전담 감사관 담당
- 오독 가능성은 오독 감사관 담당 (cards 만)
${JSON_OUTPUT_RULE}`
}

// ── Misreading (cards 단계 한정) ────────────────────────────────

export function buildMisreadingAudit(
  hook: Hook,
  graph: Graph,
  cards: Card[],
): string {
  // misreadAs 는 atom id 로 반환받도록 유도.
  return `너는 **오독 가능성 감사관**이다. 각 카드를 다른 모든 정보 없이 읽었을 때 **의도된 atom 과 다른 atom 을 가리킨다고 오해할 여지** 가 있는 카드를 찾는다.

## 참고: Hook
${summarizeHook(hook)}

## 참고: Graph (특히 atoms 목록 — misreadAs 는 이 중 id 선택)
${summarizeGraph(graph)}

## 검토 대상: Cards
${summarizeCards(cards)}

## 네가 찾는 것

- 카드 surface 만 읽고 (카드의 의도된 link 와 다른) 특정 atom 을 높은 확신으로 지목하게 되는 경우
- 주어 익명화가 깨진 경우: 본문에서 특정 용의자를 3개 이상 속성으로 식별 가능
- \`direct\` 링크가 실제 범인을 강하게 지목하여 "그래프 단락" 발생
- \`misdirection\` 링크가 의도한 오해를 유발하지 못함 (또는 의도보다 과도)

## 출력 특례

일반 issue 스키마에 더해 **misreadAs (atomId) + confidence (0..1)** 를 반드시 채울 것:

\`\`\`json
{
  "issues": [
    {
      "severity": "blocking" | "warning" | "suggestion",
      "where": "card#7",
      "reason": "이 카드의 '240mm 짧은 부츠' 묘사는 박지은을 직접 지목하게 됨",
      "misreadAs": "atom-id 문자열",
      "confidence": 0.75
    }
  ]
}
\`\`\`

- confidence: "아무 정보 없이 이 카드만 보고 misreadAs atom 을 떠올릴 확률" 추정치.
- 의도된 misdirection 이라면 severity=suggestion 으로 낮춰도 됨.

${JSON_OUTPUT_RULE}`
}

// ── 디스패처 ───────────────────────────────────────────────────

export function buildAuditorPrompt(
  kind: AuditorKind,
  target: AuditTarget,
  hook: Hook,
  graph: Graph,
  cards: Card[],
  sheets?: CharacterSheet[],
): string {
  switch (kind) {
    case 'timeline':    return buildTimelineAudit(target, hook, graph, cards, sheets)
    case 'geography':   return buildGeographyAudit(target, hook, graph, cards, sheets)
    case 'consistency': return buildConsistencyAudit(target, hook, graph, cards, sheets)
    case 'misreading':
      if (target !== 'cards') throw new Error('misreading 감사관은 cards 단계 전용')
      return buildMisreadingAudit(hook, graph, cards)
  }
}

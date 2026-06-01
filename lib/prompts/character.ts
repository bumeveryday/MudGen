import type { Hook, Graph, Card, CharacterSheet, AuditIssue } from '../types'

/**
 * Character Narrative 생성 프롬프트 (spec §4 [4] 1패스).
 * 입력: Hook + Graph + Cards + targetCharacter (이름).
 * 출력: CharacterSheet — narrative(background/dayOf/relationships/alibi) + secrets[] + goals[] + introduction.
 *
 * 원칙:
 *   · 각 캐릭터는 **자기 Fact 를 이미 아는 상태** 로 narrative 를 씀.
 *   · Fact(atom.fact) 는 불변. narrative 는 사실 위에 감정·거짓말·태도만 얹음.
 *   · 이 캐릭터의 secret atom 만 본인 시트 secret[] 에 올림. 다른 캐릭터의 secret 은 언급 금지(몰라야 함).
 *   · truth atom 은 캐릭터가 "아는 범위만" 자기 시트에 반영 (전부 다 알지는 않음).
 */
export function buildCharacterPrompt(
  hook: Hook,
  graph: Graph,
  cards: Card[],
  targetName: string,
): string {
  const target = targetName
  const isMurderer = graph.murderer === target
  const ownSecrets = graph.atoms.filter(a => a.kind === 'secret' && a.owner === target)
  const otherPlayers = graph.playerNames.filter(n => n !== target)

  // 이 캐릭터와 "접점" 있는 카드 — relevantChar 일치 또는 자기 secret atom link 포함
  const relevantCards = cards.filter(c =>
    c.relevantChar === target ||
    c.links.some(l => ownSecrets.some(s => s.id === l.atomId)),
  )

  // 비범인: 자기가 partialWitness 인 pastEvent 만, 자기 'knows' 부분만 노출.
  // 다른 witness 의 knows 는 **차단** (asymmetry 보존).
  const myWitnessedFragments = !isMurderer
    ? (graph.pastEvents ?? []).flatMap(e => {
        const w = e.partialWitnesses.find(pw => pw.name === target)
        return w ? [{ when: e.when, where: e.where, knows: w.knows }] : []
      })
    : []

  // 범인: 전체 murdererArc + 전체 pastEvents 요약 (본인이 그 사건들의 *주체*).
  // traces 는 카드 단계 재료라 캐릭터 단계엔 노출 X.
  const murdererArc = isMurderer ? (graph.murdererArc ?? []) : []
  const murdererPastEvents = isMurderer ? (graph.pastEvents ?? []) : []

  return `너는 한국어 머더 미스터리 시나리오 작가다. **"${target}"** 이라는 용의자 한 명의 **캐릭터 시트 Narrative** 를 1인칭으로 작성하라.

## 역할

${target}${isMurderer ? ' — **당신이 범인입니다.** (시트에 직접 "나는 범인이다" 라고 쓰지 말 것. 플레이어가 연기 중 자기 관점으로 서술)' : ' — 용의자 (범인 아님)'}

## Hook 배경
${hook.prose}

시대·장소: ${hook.setting} · 톤: ${hook.mood}

## 확정된 사건 골자

- 피해자: ${graph.victim.name} (${graph.victim.job})
- 시놉시스: ${graph.synopsis}
- 차단 사유(경찰 없이 조사하는 이유): ${graph.containment}
- 같이 모인 다른 용의자: ${otherPlayers.join(', ')}

## 당신(${target}) 이 아는 진상 범위

### 당신의 비밀(secret atom) — 이것만 secrets[] 에 반영

${ownSecrets.length
  ? ownSecrets.map(a => `- (atomId: ${a.id}) ${a.slotLabel}: ${a.fact ?? ''}`).join('\n')
  : '- (비밀 없음)'}
${isMurderer && murdererArc.length ? `

### 범인인 당신의 동기 아크 (본인 내면의 시간순 변형)

${murdererArc.map(s => `- [stage ${s.stage} · ${s.kind}] ${s.description}`).join('\n')}

> 이 아크는 **당신 안의 풍경**. 외부 도덕 평가 없이, 본인 시점에서 어떻게 말이 됐는지로 풀 것. background 의 뼈대로 사용.` : ''}
${isMurderer && murdererPastEvents.length ? `

### 본인이 주체였던 과거 사건들

${murdererPastEvents.map(e => `- [${e.when} · ${e.where}] ${e.summary}`).join('\n')}

> 이 사건들은 모두 당신의 시간. background 에 1인칭 회상으로 녹여쓸 것. 다만 **다른 용의자가 어디까지 봤는지** 는 당신도 다 모를 수 있다.` : ''}
${!isMurderer && myWitnessedFragments.length ? `

### 당신이 부분 목격한 과거 사건 (단편 — 당신이 본/들은/짐작한 그대로)

${myWitnessedFragments.map(f => `- [${f.when} · ${f.where}] ${f.knows}`).join('\n')}

> 위 단편은 **당신 시점의 기억** 이다. 다른 인물이 같은 사건에서 본 단면은 다를 수 있으나 **당신은 모름**. background 에 자연스럽게 회상·인상으로 녹이되, 사건의 *전모* 를 아는 척 쓰지 말 것.` : ''}

### 공개 진상(truth atom) — 당신이 아는 범위까지만 시트에 자연스럽게 반영

${graph.atoms.filter(a => a.kind === 'truth').map(a =>
  `- [A:${a.id}] ${a.slotLabel}: ${a.fact ?? ''}`,
).join('\n')}

> 주의: 위 truth atom 중 **사건 당일 현장에서 알 수 없는 것** (예: 피해자 사망 원인의 법의학적 정보) 은 당신 시트에 **모르는 것처럼** 서술. ${isMurderer ? '범인이므로 자기 범행 세부는 "자기 관점의 기억" 으로 알 것.' : '일반 용의자는 자기 직·간접 관찰 범위 내에서만.'}

### 다른 용의자의 비밀

${graph.playerNames.filter(n => n !== target).map(other => {
  const theirSecrets = graph.atoms.filter(a => a.kind === 'secret' && a.owner === other)
  return theirSecrets.length
    ? `- ${other}: ${theirSecrets.map(a => a.slotLabel).join(' · ')} ← 당신은 **모름**. 시트에 암시 금지.`
    : ''
}).filter(Boolean).join('\n')}

## 당신과 관련된 카드 (참고)

${relevantCards.length
  ? relevantCards.map(c => `[카드 #${c.number}] ${c.title} @ ${c.location}\n  surface: ${c.surface}\n  이 카드가 당신의 진실/비밀과 접점.`).join('\n\n')
  : '(특별히 당신 이름이 적힌 카드는 없음. 하지만 카드 전량의 진상과 정합해야 함.)'}

## 네가 해야 하는 것

**"${target}" 1인칭 시점의 CharacterSheet JSON 을 반환.** 필드별 지침:

- \`background\`: 8~12문장. 당신의 과거·현재 처지·왜 이 모임에 왔는지·피해자와의 관계. 감정·심리·말투까지 녹여쓸 것. ${isMurderer ? '**위 동기 아크와 과거 사건들이 background 의 뼈대.** 누적된 압력이 임계로 가는 시간을 1인칭 회상으로 풀어, 외부엔 끔찍하지만 본인 안에선 그것밖에 길이 없었던 풍경으로 만들 것.' : '**위 부분 목격 단편이 있다면** background 안에 회상·인상의 형태로 자연스럽게 녹여쓸 것 — 사건의 전모는 모른 채, 단지 그 한 장면을 기억하는 사람의 말투로.'}
- \`dayOf\`: 사건 당일 당신의 실제 행적. **당신이 실제로 한 일 전부 — 알리바이가 진실인지 거짓인지 여기선 사실대로.** GM 이 읽고 플레이 시 일관성 유지할 근거.
- \`relationships\`: 다른 용의자 각각과의 관계 (${otherPlayers.join(', ')}). 한 줄씩.
- \`alibi\`: 다른 용의자·수사 앞에서 **공식적으로 주장할 알리바이**. ${isMurderer ? '거짓이어도 좋음. dayOf 와 어긋남에 주의.' : '대체로 진실이되 약간의 회색 영역 허용.'}
- \`secrets\`: 위 "당신의 비밀" atom 목록 전부를 1:1 로 옮기되, atom.fact 를 **narrative 로 감정·계기·거짓말 얹어** 2~4문장으로 풀어쓸 것. points 는 atom 의 중요도에 따라 5~20.
- \`goals\`: 당신이 이 모임에서 **달성하고 싶은 것** 2~3개. 추리 게임의 승리 조건 겸 롤플레이 유인. points 5~15.
- \`introduction\`: 게임 시작 시 다른 플레이어 앞에서 본인을 2~3문장 한 번에 소개하는 대사.

## 출력 형식 (JSON 만)

\`\`\`json
{
  "name": "${target}",
  "job": "캐릭터의 직업/신분",
  "isMurderer": ${isMurderer},
  "background": "...",
  "dayOf": "...",
  "relationships": "...",
  "alibi": "...",
  "secrets": [
    { "content": "...", "points": 15, "atomId": "${ownSecrets[0]?.id ?? 'atom-id'}" }
  ],
  "goals": [
    { "content": "...", "points": 10 }
  ],
  "introduction": "..."
}
\`\`\`

- atomId 는 위 "당신의 비밀" 목록의 id 를 정확히 사용.
- 다른 필드 추가 금지. JSON 외 텍스트 금지.`
}

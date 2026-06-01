import type { Hook, Graph, CardSkeletonEntry } from '../types'

/**
 * Cards 생성 프롬프트 (Pass 2 — surface 작성).
 * - 입력: Hook + Graph + 작가가 클러스터한 CardSkeletonEntry[]
 * - 출력: Card[] — 1 entry → 1 card. surface, links[] (role/weight/basis/unlockedBy), tier, isPublic, notesForGM
 * - 철학:
 *     · skeleton 단계에서 atom 커버리지·각도 다양화는 이미 작가가 검수 완료
 *     · 이 단계는 *각 entry 를 카드 본문으로 펼치는* 작업
 *     · entry.atomIds 는 그대로 카드의 link 후보. role/weight/basis 는 LLM 이 결정
 *     · direct surface 는 주어 익명화 (그래프 단락 방지)
 */
export function buildCardsPrompt(hook: Hook, graph: Graph, entries: CardSkeletonEntry[]): string {
  const atomsDump = graph.atoms
    .map(
      (a, i) =>
        `  [A${i + 1}] id=${a.id} kind=${a.kind} layer=${a.layer}${a.owner ? ` owner=${a.owner}` : ''} · ${a.slotLabel} · ${a.fact ?? '(빈 fact)'}`,
    )
    .join('\n')

  const pastEvents = graph.pastEvents ?? []
  const arc = graph.murdererArc ?? []
  const pastEventsDump = pastEvents.length === 0
    ? '  (과거 사건 없음)'
    : pastEvents.map(e => {
        const stageAtomIds = arc.find(s => s.stage === e.arcStage)?.atomIds ?? []
        const stageAtoms = stageAtomIds
          .map(id => graph.atoms.find(a => a.id === id))
          .filter((a): a is NonNullable<typeof a> => Boolean(a))
        const atomsLabel = stageAtoms.length
          ? stageAtoms.map(a => `${a.slotLabel} (id=${a.id})`).join(' / ')
          : '(stage 결합 atom 없음)'
        return `  [${e.id}] ${e.when} · ${e.where} (arcStage ${e.arcStage})
    summary: ${e.summary}
    traces: ${e.traces.length ? e.traces.join(', ') : '(없음)'}
    이 stage 와 결합된 atom: ${atomsLabel}`
      }).join('\n\n')

  const entriesDump = entries
    .map((e, i) => {
      const atomLabels = e.atomIds
        .map(id => graph.atoms.find(a => a.id === id))
        .filter((a): a is NonNullable<typeof a> => Boolean(a))
        .map(a => `${a.slotLabel} (${a.id})`)
        .join(' · ')
      return `  [E${i + 1}] entryId=${e.id} source=${e.source}${e.pastEventId ? ` pastEventId=${e.pastEventId}` : ''} layerHint=${e.layerHint ?? '?'}
    topic:  ${e.topic}
    anchor: ${e.anchor}
    atoms:  ${atomLabels || '(미지정)'}`
    })
    .join('\n\n')

  const cardCountTarget = entries.length
  const secondReadMin = graph.playerNames.length

  return `너는 한국어 머더 미스터리의 단서 카드 *본문 작성자* 다. 작가가 클러스터·검수를 마친 **단서 entry 목록** 을 받아서, 각 entry 를 **1장의 카드 본문(surface)** 으로 펼쳐라. **entry 개수와 카드 개수는 1:1** 이다.

## 배경 (Hook 요약)

- 시대·장소: ${hook.setting}
- 장르/톤: ${hook.genre}/${hook.mood}
- 플레이어 수: ${hook.playerCount}
- 작가 주입 Hook:
${hook.prose.split('\n').map(l => '  ' + l).join('\n')}

${graph.trickSketch ? `핵심 트릭(작가 메모): ${graph.trickSketch}\n` : ''}${graph.keyRelations ? `관계 압력(작가 메모): ${graph.keyRelations}\n` : ''}

## 고정 인물

- 용의자(플레이어): ${graph.playerNames.join(', ')}
- 범인: ${graph.murderer}  ← 이 정보는 GM 전용, surface 에 직접 드러나면 안 됨
- 피해자: ${graph.victim.name} (${graph.victim.job})
${graph.npcs.length ? `- NPC: ${graph.npcs.map(n => `${n.name}(${n.role})`).join(', ')}` : ''}

## Atom 목록 (참조용)

${atomsDump}

## Past Events 목록 (과거 흔적의 1차 재료)

${pastEventsDump}

## 작가가 클러스터한 Entry 목록 (1 entry = 1 card)

${entriesDump}

## 네가 해야 하는 것

각 entry 를 카드 1장으로 펼친다. \`number\` 는 1부터 entry 순서대로. 카드 \`links[]\` 는 entry.atomIds 를 그대로 옮기되 role/weight/basis 는 카드 surface 에 맞춰 결정한다.

### 규칙 1 — entry → card 매핑

- 카드 1장 ↔ entry 1개 (총 ${cardCountTarget}장).
- entry.topic 은 카드 GM 시야의 핵심 사실 — title 과 surface 의 의미 골자가 됨.
- entry.anchor 는 location 과 발견 맥락 — surface 의 "어떻게 발견되는가" 부분.
- entry.atomIds 의 모든 atom 은 카드 \`links[]\` 에 들어가야 한다. 추가 atom 도 약하게 가리키면 misdirection 으로 link 추가 가능.

### 규칙 2 — 카드 링크 타입

각 카드의 \`links[]\` 배열에 연결된 atom 들을 기술한다:

- \`role: "direct"\` — 이 카드 단독으로 해당 atom 을 강하게 증명 (강한 링크)
- \`role: "corroborating"\` — 다른 경로와 합쳐야 증명 (보조 링크)
- \`role: "misdirection"\` — 처음 읽었을 때 **다른** atom 을 가리키는 듯 보임 (함정 링크). \`basis\` 에 "이 카드가 atom X 를 가리키는 듯 보이지만 실제로는 Y 의 misdirection" 이라고 쓸 것.
- 선택: \`unlockedBy: "atomId"\` — 해당 atom 이 게임 중 공개된 **후에야** 이 링크가 활성화되는 조건부(second-read) 링크.

\`weight\` 는 0..1. direct=0.7~1.0, corroborating=0.3~0.6, misdirection=0.4~0.7.

\`basis\` 는 **작가용 주석**: "이 카드의 이 문장이 이 atom 을 가리키는 이유" 를 한국어로 1~2문장. surface 와 별개로 편집 가능한 근거.

### 규칙 3 — 주어 익명화 (그래프 단락 방지)

- \`direct\` 링크의 surface 는 **주어를 가리는 표현** 을 사용하라:
  - 나쁨: "박지은이 10시에 차고 문을 열었다."
  - 좋음: "차고의 뒷문은 10시 04분에 안쪽에서 열렸다. 발자국은 240mm 짧은 부츠 자국."
- 한 카드에 특정 인물 식별 속성(외모·말투·습관) 3개 이상 겹치지 말 것.
- \`misdirection\` 링크의 surface 는 강한 서술 허용 (그래프가 진짜 범인 아님을 보증).

### 규칙 4 — second-read / unlockedBy

- 이 단계에서는 \`unlockedBy\` 를 *임의로 추가하지 말 것*. 기본은 모든 link 의 \`unlockedBy: null\`.
- second-read(이중 읽기) 결합은 작가가 다음 단계(Pass 3, manual merge)에서 직접 만든다.
- 단, entry.topic 자체가 명백한 "X 가 공개되면 다르게 읽힌다" 구조면 \`unlockedBy\` 1개까지 허용.

### 규칙 5 — tier / isPublic 분배

- \`tier: 1\` (시작 공개, isPublic=true): 시놉시스 낭독 직후 모두 공유되는 현장 기초 정보. 총 2~4장. layerHint=표층 인 present 카드 위주.
- \`tier: 2\` (조사로 획득, isPublic=false): 장소 탐색·인물 수색·아이템 감정으로 얻는 단서. 다수.
- \`tier: 3\` (교환 필수, isPublic=false): 한 캐릭터가 독점 소지하여 다른 캐릭터와 교환해야 공유되는 카드. 용의자 수(${secondReadMin})만큼(±1). layerHint=비밀 또는 트릭 또는 secret atom 중심.

### 규칙 6 — 표면 작성

- entry.source=present: 당일 현장 카드. surface 는 *지금 그 자리에서 보이는 것* 을 묘사.
- entry.source=past: 과거 흔적 카드. surface 는 **지금 발견된 옛 물건/기록** (편지·메모·일기·옛 사진·문자 백업·진료기록·녹취·신문 스크랩 등). location 은 *그 흔적이 지금 발견된 자리*.
- partialWitnesses.knows 는 *증언* — 카드 surface 로 직접 화하지 말 것. 그건 character 시트가 1인칭으로 풀어낸다.

## 출력 형식 (JSON 만)

\`\`\`json
{
  "cards": [
    {
      "number": 1,
      "entryId": "(이 카드가 펼쳐낸 entry 의 id)",
      "title": "깨진 찻잔",
      "surface": "...(플레이어가 읽는 본문. 주어 익명화 규칙 준수)",
      "location": "서재",
      "tags": ["도자기", "탁자"],
      "tier": 2,
      "isPublic": false,
      "links": [
        {
          "atomId": "(Graph.atoms 의 id 문자열)",
          "role": "direct",
          "weight": 0.85,
          "basis": "찻잔 깨진 각도가 밀친 방향을 특정하여 살인 시점 직전 격투를 증명.",
          "unlockedBy": null
        }
      ],
      "notesForGM": "플레이어가 이 카드를 발견한 시점에 시간대 추리 탄력을 받음.",
      "relevantChar": "홍길동"
    }
  ]
}
\`\`\`

- \`entryId\` 는 위 Entry 목록의 \`entryId=...\` 값을 그대로 적을 것. 출력 카드 순서 = entry 순서.
- \`atomId\` 는 atom 목록의 \`A1/A2/...\` 가 아니라 실제 atom.id 문자열.
- 카드 자체의 id/hash 는 출력하지 말 것 (서버 생성).
- \`unlockedBy\` 가 없는 링크는 필드 생략 또는 null.
- 전체 응답은 JSON 한 덩어리. 다른 설명·마크다운 금지.`
}

import type { Hook, Graph } from '../types'

/**
 * Cards 생성 프롬프트.
 * - 입력: Hook + Graph (atoms + playerNames + victim + murderer + synopsis + containment)
 * - 출력: Card[] — surface, links[] (role/weight/basis/unlockedBy), tier, isPublic, notesForGM
 * - 철학 (spec §3, DESIGN_DISCUSSION §3~§4):
 *     · 카드 총합 = 모든 atom 을 커버 (수용성)
 *     · 각 atom 에 독립 경로 ≥ 2 (회복력)
 *     · 한 카드가 여러 atom 을 동시 가리킬 수 있음 (하이퍼엣지)
 *     · direct surface 는 주어 익명화 (그래프 단락 방지)
 */
export function buildCardsPrompt(hook: Hook, graph: Graph): string {
  const cardCountTarget = Math.max(18, graph.atoms.length * 2)
  const secondReadMin = graph.playerNames.length

  const atomsDump = graph.atoms
    .map(
      (a, i) =>
        `  [A${i + 1}] id=${a.id} kind=${a.kind}${a.owner ? ` owner=${a.owner}` : ''} · ${a.slotLabel} · ${a.fact ?? '(빈 fact)'}`,
    )
    .join('\n')

  return `너는 한국어 머더 미스터리의 단서 카드 설계자다. 이미 확정된 **Graph(진상 atom + 등장인물)** 기반으로 단서 카드 전량을 **JSON 한 번** 에 생성하라.

## 배경 (Hook 요약)

- 시대·장소: ${hook.setting}
- 장르/톤: ${hook.genre}/${hook.mood}
- 플레이어 수: ${hook.playerCount}
- 작가 주입 Hook:
${hook.prose.split('\n').map(l => '  ' + l).join('\n')}

${hook.trickSketch ? `핵심 트릭: ${hook.trickSketch}\n` : ''}

## 고정 인물

- 용의자(플레이어): ${graph.playerNames.join(', ')}
- 범인: ${graph.murderer}  ← 이 정보는 GM 전용, surface 에 직접 드러나면 안 됨
- 피해자: ${graph.victim.name} (${graph.victim.job})
${graph.npcs.length ? `- NPC: ${graph.npcs.map(n => `${n.name}(${n.role})`).join(', ')}` : ''}

## Atom 목록 (카드가 가리킬 원자 진상·비밀)

${atomsDump}

## 네가 해야 하는 것

### 규칙 1 — 수용성 (모든 atom 은 카드로 커버되어야 한다)

- 모든 atom 은 **최소 2장 이상의 카드** 에 link 되어야 한다 (독립 경로 확보).
- 한 atom 의 여러 경로 중 최소 1개는 \`role: "direct"\` 또는 2개 이상 \`role: "corroborating"\` 조합.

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

### 규칙 4 — second-read 카드 (캐릭터별 비밀 1장 + 추가)

- **최소 ${secondReadMin} 장** 의 카드는 \`links[]\` 중 하나에 \`unlockedBy\` 를 가져야 한다.
- 기본 권장: 각 용의자의 secret atom 1개당, **그 atom 이 "unlockedBy" 가 되는** 카드 1장. 즉 다른 atom 이 그 secret 공개 후에야 새로 읽히는 구조.
- 표면상으로는 A 를 가리키다가, atom X 공개 후 B 를 가리키는 카드 = "second-read" 카드.

### 규칙 5 — tier / isPublic 분배

- \`tier: 1\` (시작 공개, isPublic=true): 시놉시스 낭독 직후 모두 공유되는 현장 기초 정보. 총 2~4장.
- \`tier: 2\` (조사로 획득, isPublic=false): 장소 탐색·인물 수색·아이템 감정으로 얻는 단서. 다수.
- \`tier: 3\` (교환 필수, isPublic=false): 한 캐릭터가 독점 소지하여 다른 캐릭터와 교환해야 공유되는 카드. 용의자 수만큼(±1).

### 규칙 6 — 카드 수·분포

- 총 **${cardCountTarget}장 ± 2** 생성.
- 장소는 다양하게. 같은 장소 카드는 3장 이하.
- 카드별 linked atom 수 평균 1.5~2.5 (한 카드 1~3 atom).

## 출력 형식 (JSON 만)

\`\`\`json
{
  "cards": [
    {
      "number": 1,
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

- \`atomId\` 는 위 atom 목록의 \`A1/A2/...\` 가 아니라 실제 atom.id 문자열을 적을 것. (아래 실제 id 매핑 확인)
- id 매핑:
${graph.atoms.map((a, i) => `  A${i + 1} → ${a.id}`).join('\n')}
- 카드 자체의 id/hash 는 출력하지 말 것 (서버 생성).
- \`unlockedBy\` 가 없는 링크는 필드 생략 또는 null.
- 전체 응답은 JSON 한 덩어리. 다른 설명·마크다운 금지.`
}

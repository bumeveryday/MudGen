import type { Hook } from '../types'

/**
 * Graph 초안 생성 프롬프트.
 * - 입력: 작가가 작성한 Hook (산문 치료서 + 기본 설정)
 * - 출력: atoms (slot+fact), playerNames, victim, npcs, murderer, synopsis, containment
 * - 원칙: hook 의 구체적 이미지를 건드리지 않고, 그 이미지가 요구하는 진상·비밀 atom 과 인물을 역산.
 * - atom.fact 는 "사실 골자" 수준. 1인칭 서사·감정은 character 단계에서 채우므로 여기서 쓰지 않음.
 */
export function buildGraphDraftPrompt(hook: Hook): string {
  const moodLabel = { comic: '코믹·경쾌', serious: '진지·정극', dark: '음울·무거움' }[hook.mood]
  const priorityLabel = {
    deduction: '추리 비중 우선 (단서 정교함·논리 엄밀)',
    roleplay: '롤플레이 비중 우선 (감정·관계·연기)',
    balanced: '추리/롤플레이 균형',
  }[hook.priority]

  return `너는 경력 있는 한국어 머더 미스터리 시나리오 작가다. 작가가 제시한 **산문 치료서(Hook)** 를 읽고, 그 Hook 의 구체적 이미지를 받들어 **진상·비밀 atom 목록** 과 **등장인물·시놉시스** 초안을 JSON 하나로 출력하라.

## 입력 Hook

- 시대·장소: ${hook.setting}
- 장르: ${hook.genre === 'modern' ? '현대' : '판타지/비현대'}
- 톤: ${moodLabel}
- 플레이어 수(용의자 수): ${hook.playerCount}명
- 작품 우선순위: ${priorityLabel}

### 산문 치료서
${hook.prose}

${hook.trickSketch ? `### 핵심 트릭 요약 (작가 고정)\n${hook.trickSketch}\n` : ''}
${hook.keyRelations ? `### 관계 압력 요약 (작가 고정)\n${hook.keyRelations}\n` : ''}

## 네가 해야 하는 것

1. **용의자 = 플레이어 캐릭터 ${hook.playerCount}명** 의 이름(한국 이름·직업 힌트 포함 가능) 확정.
2. 그 중 **범인 1명** 결정.
3. **피해자 1명** 을 작명 및 간단 기술 (용의자와 별개).
4. **조연 NPC** (목격자·제보자·제3자) 0~2명. 필요 없으면 빈 배열.
5. **시놉시스** — 게임 시작 시 GM 이 낭독할 50~80 글자의 짧은 도입.
6. **차단 사유(containment)** — 왜 경찰이 아니라 이 ${hook.playerCount}명이 자체 조사하는가. 설득력 있게 2~3문장.
7. **atoms** — 진상/비밀의 **원자 단위** 목록. 규칙:
   - 각 atom 은 \`kind\` (truth=사건 진상 조각 / secret=특정 인물의 비밀), \`slotLabel\` (짧은 라벨), \`fact\` (사실 골자 1~2문장), 그리고 secret 이면 \`owner\` (용의자 이름).
   - Hook 의 트릭·동기·타임라인이 요구하는 truth atom 전부 포함. 살인 방법·동기·기회·알리바이 붕괴 등.
   - 각 용의자마다 secret atom 1~2개 (범인은 범행 관련 secret 포함).
   - atom 은 **사실** 만 기술. "X 는 Y 를 싫어한다" 같은 감정·내면은 금지. "X 는 Y 의 명의로 카드 대출을 받았다" 같은 검증 가능한 사실만.
   - 총 atom 수: ${hook.playerCount * 3} ~ ${hook.playerCount * 4}개 권장.
   - 각 atom 은 독립. 하나가 다른 atom 내용을 문장 안에 포함하지 말 것 (카드가 고리를 만드는 것이지 atom 자체가 아님).

## 출력 형식 (JSON 만. 다른 설명·마크다운 금지.)

\`\`\`json
{
  "playerNames": ["홍길동", "김철수", "..."],
  "victim": { "name": "...", "job": "...", "description": "2~3문장 인물 소개" },
  "npcs": [
    { "name": "...", "role": "관리인/목격자/...", "description": "...", "knowledge": "GM 전용 — 이 NPC 가 아는 것" }
  ],
  "murderer": "playerNames 중 한 명",
  "synopsis": "50~80자 도입 낭독문",
  "containment": "2~3문장 차단 사유",
  "atoms": [
    {
      "kind": "truth",
      "slotLabel": "살인 방법",
      "fact": "피해자는 식후 복용한 약통에 바꿔치기된 독으로 사망했다.",
      "origin": "llm-suggested"
    },
    {
      "kind": "secret",
      "owner": "김철수",
      "slotLabel": "김철수의 재정 위기",
      "fact": "김철수는 회사 공금 200만원을 횡령하여 사채 빚을 막고 있다.",
      "origin": "llm-suggested"
    }
  ]
}
\`\`\`

- 모든 origin 필드는 \`"llm-suggested"\` 고정.
- atom status 는 fact 자동 간주, 출력에 status 생략 (서버가 채움).
- id/hash 는 출력하지 말 것 (서버가 생성).

## 품질 기준

- Hook 의 구체적 장면·트릭을 **직접 정당화** 하는 truth atom 부터 확정한 뒤 secret atom 을 배치.
- atom 의 fact 는 **누가·언제·어디서·무엇을** 수준까지. "왜" 나 감정은 서술하지 않음.
- playerNames 의 이름은 서로 구별 잘 되는 한국어 (발음·자 수 중복 최소).
- 응답은 JSON 한 덩어리. 앞뒤 설명, 코드블록 외 텍스트 모두 금지.`
}

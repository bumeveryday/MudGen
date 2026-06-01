import type { Hook, Graph } from '../types'

export type GraphPriorDraft = Omit<Graph, 'id' | 'hash' | 'createdAt' | 'hookHash'>

/**
 * Graph 초안 생성 프롬프트.
 * - 입력: 작가가 작성한 Hook (산문 치료서 + 기본 설정), 옵션으로 priorDraft (재생성 시 작가 편집본)
 * - 출력: atoms (slot+fact), playerNames, victim, npcs, murderer, synopsis, containment,
 *        murdererArc (시간순 동기 변형), pastEvents (관찰 가능한 과거 사건 + 파편 분배)
 * - 원칙: hook 의 구체적 이미지를 건드리지 않고, 그 이미지가 요구하는 진상·비밀 atom 과 인물을 역산.
 * - atom.fact 는 "사실 골자" 수준. 1인칭 서사·감정은 character 단계에서 채우므로 여기서 쓰지 않음.
 * - 사건은 *당일 + 과거* 의 이중 구조. 당일은 영화의 1막, 과거는 그 막을 가능케 한 인물 전사.
 * - priorDraft 가 있으면: 작가의 편집을 *존중* — 빈 곳만 보강, 기존 구조 유지.
 */
export function buildGraphDraftPrompt(hook: Hook, priorDraft?: GraphPriorDraft): string {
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

## 네가 해야 하는 것

1. **용의자 = 플레이어 캐릭터 ${hook.playerCount}명** 의 이름(한국 이름·직업 힌트 포함 가능) 확정.
2. 그 중 **범인 1명** 결정.
3. **피해자 1명** 을 작명 및 간단 기술 (용의자와 별개).
4. **조연 NPC** (목격자·제보자·제3자) 0~2명. 필요 없으면 빈 배열.
5. **시놉시스** — 게임 시작 시 GM 이 낭독할 50~80 글자의 짧은 도입.
6. **차단 사유(containment)** — 왜 경찰이 아니라 이 ${hook.playerCount}명이 자체 조사하는가. 설득력 있게 2~3문장.
7. **atoms** — 진상/비밀의 **원자 단위** 목록. 규칙:
   - 각 atom 은 \`kind\` (truth=사건 진상 조각 / secret=특정 인물의 비밀), \`slotLabel\` (짧은 라벨), \`fact\` (사실 골자 1~2문장), \`layer\` (추리 동학 층위), 그리고 secret 이면 \`owner\` (용의자 이름).
   - **layer 분류** — 각 atom 이 추리 흐름상 어느 층위에 있는지 명시. 4분할:
     · \`표층\`: 진입점. 현장에서 누구나 쉽게 알 수 있는 사실 (시간·장소·외형). 게임 도입부에 풀려야 함.
     · \`중층\`: 두어 단서 조합으로 도달. 캐릭터별 비밀·관계 균열·가짜 알리바이·동기 후보. *각 용의자마다 최소 1개의 중층 secret atom 보장*.
     · \`비밀\`: 사건의 **왜** — 범인의 진짜 동기, 피해자가 숨긴 비밀. 보통 owner 는 범인 또는 피해자(피해자는 truth로). 1~3개.
     · \`트릭\`: 사건의 **어떻게** — 살해 방법·기회·물리 메커니즘·알리바이 붕괴의 결정타. 보통 truth (또는 범인/공범 secret). 1~3개.
   - 균형: 표층 30~40%, 중층 40~50%, 비밀+트릭 합쳐서 15~25% (각각 1~3개). 카타르시스가 *비밀 갈래* 와 *트릭 갈래* 두 축에서 따로 풀리며 합류해야 강해진다.
   - Hook 의 트릭·동기·타임라인이 요구하는 truth atom 전부 포함. 살인 방법·동기·기회·알리바이 붕괴 등.
   - 각 용의자마다 secret atom 1~2개 (범인은 범행 관련 secret 포함). **무고한 용의자의 secret 은 \`중층\` 에서 멈춘다 — 비밀/트릭 은 범인·피해자 축에만 집중.** 예외: 공범·방조자가 있는 시나리오면 그 인물의 secret 1개를 비밀 또는 트릭으로 둘 수 있음.
   - **균형 규칙** (드라마틱 분배):
     · 모든 용의자가 사건·피해자와 직접 엮이는 동기/이해관계 atom 을 1개 이상 갖는다 — 무해해서 플레이가 비어버리는 인물 금지.
     · 한 용의자 X 에게 다른 모든 용의자의 의심·적대를 끌어올 atom 이 집중되면 안 된다. 갈등 축은 인물들 사이에 분산해 "모두가 X 한 명만 의심하는" 구도 회피.
     · 용의자별 secret atom 의 비중이 비슷한 자릿수가 되도록 — 한 명은 비밀 잔뜩, 한 명은 거의 없음 구도 금지.
   - atom 은 **사실** 만 기술. "X 는 Y 를 싫어한다" 같은 감정·내면은 금지. "X 는 Y 의 명의로 카드 대출을 받았다" 같은 검증 가능한 사실만.
   - 총 atom 수: ${hook.playerCount * 3} ~ ${hook.playerCount * 4}개 권장.
   - 각 atom 은 독립. 하나가 다른 atom 내용을 문장 안에 포함하지 말 것 (카드가 고리를 만드는 것이지 atom 자체가 아님).

8. **murdererArc** — 범인이 살인까지 가는 **시간순 5~7단계**. *외부 사건* 이 아니라 **내면 변화** (믿음·자기서사의 변형) 위주로 서술.
   - 각 단계 \`kind\`: \`belief\` (평생 믿어온 자기 서사) / \`crack\` (그 믿음에 균열을 낸 사건) / \`rationalization\` (자기 정당화 논리 형성) / \`threshold\` (마지막 임계점) / \`decision\` (살인 결심) / \`aftermath\` (사후 처리·심리). 보통 belief → crack → rationalization → threshold → decision → aftermath 흐름이지만 단계 합쳐도 됨.
   - 각 단계 \`description\`: 1~3문장. **그 사람 안의 풍경** — 외부 도덕 평가 없이, 본인 시점에서 어떻게 말이 됐는지.
   - 각 단계 \`atomIds\`: 그 단계와 인과 결합된 atom 의 slotLabel (id 는 서버가 부여하므로 출력 단계에선 slotLabel 사용. 서버가 변환).
   - **공감 가능한 분노 + 안쓰러운 광기** 가 시트에서 자연 발생하도록 — "외부에선 끔찍하지만 그 사람의 누적된 현실 안에선 그것밖에 없었던 것처럼 느껴지는" 흐름.
   - 진부한 단일 동기 회피 — 보통 2~3가지 압력이 겹친 결과 (자기 서사 붕괴 / 누적 모멸 / 사랑 변질 / 누군가를 지키기 / 과거 죄의 추격 등이 전형).

9. **pastEvents** — murdererArc 의 결정적 단계 중 **2~3개** 만 골라 *관찰 가능한 과거 사건* 으로 정형화. 다른 인물들이 옆에서 *부분적으로* 목격한 단면이 카드·증언으로 분배될 자리.
   - \`id\`: \`past-1\`, \`past-2\` 같은 고유 식별자 (graph 내).
   - \`when\`: "5년 전 봄", "사건 3개월 전" 같은 자연어 시점.
   - \`where\`: 장소.
   - \`summary\`: 사건 요약 2~3문장.
   - \`traces\`: 남은 흔적 배열 — "주고받은 편지", "병원 진료기록", "옛 가족사진", "옛 메시지 기록" 등. 1~3개. (이게 카드의 1차 재료.)
   - \`partialWitnesses\`: 이 사건을 *부분적으로* 본 다른 용의자 1~2명. \`name\` + \`knows\` (이 인물이 *어떤 단면만* 알고 있는지 — "보았다/들었다/짐작한다" 형태). 1명을 \`asMisreading: true\` 로 두면 *오해한 단면* — 추리의 노이즈 (선택).
   - \`arcStage\`: 위 murdererArc 의 stage 번호와 결합.
   - **양적 가드**: pastEvents 는 2~3개로 제한. arc 5~7단계 중 *관찰 가능한* 것만 추리고, 나머지 단계는 범인 본인 시트 내면 묘사로만 처리. **당일 사건의 긴박함은 유지** — 과거가 비대해져 회상극이 되면 안 됨.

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
      "slotLabel": "사망 시각",
      "fact": "피해자는 22:30~23:00 사이에 사망했다.",
      "origin": "llm-suggested",
      "layer": "표층"
    },
    {
      "kind": "truth",
      "slotLabel": "살인 방법",
      "fact": "피해자는 식후 복용한 약통에 바꿔치기된 독으로 사망했다.",
      "origin": "llm-suggested",
      "layer": "트릭"
    },
    {
      "kind": "truth",
      "slotLabel": "범행 동기",
      "fact": "범인은 5년 전 피해자의 모함으로 잃은 가족 사업 복구를 위해 살해를 결심했다.",
      "origin": "llm-suggested",
      "layer": "비밀"
    },
    {
      "kind": "secret",
      "owner": "김철수",
      "slotLabel": "김철수의 재정 위기",
      "fact": "김철수는 회사 공금 200만원을 횡령하여 사채 빚을 막고 있다.",
      "origin": "llm-suggested",
      "layer": "중층"
    }
  ],
  "murdererArc": [
    { "stage": 1, "kind": "belief",          "description": "범인이 평생 믿어온 자기 서사 1~3문장.",       "atomIds": ["김철수의 재정 위기"] },
    { "stage": 2, "kind": "crack",           "description": "그 믿음에 균열을 낸 사건 — 본인 안의 동요.", "atomIds": ["..."] },
    { "stage": 3, "kind": "rationalization", "description": "자기 정당화 논리. 본인은 어떻게 합리화했는가.", "atomIds": [] },
    { "stage": 4, "kind": "threshold",       "description": "여기서 더는 못 가. 마지막 한 방울.",           "atomIds": ["..."] },
    { "stage": 5, "kind": "decision",        "description": "살인 결심. 그 순간의 내면.",                   "atomIds": ["살인 방법"] },
    { "stage": 6, "kind": "aftermath",       "description": "사후 처리와 본인이 견디는 방식.",              "atomIds": [] }
  ],
  "pastEvents": [
    {
      "id": "past-1",
      "when": "5년 전 봄",
      "where": "옛 직장 사무실",
      "summary": "구체적 과거 사건 2~3문장.",
      "traces": ["주고받은 편지 묶음", "당시 회의 녹취 일부"],
      "partialWitnesses": [
        { "name": "이수민", "knows": "그날 두 사람이 다투는 소리를 복도에서 들었다. 내용은 모름." },
        { "name": "박지호", "knows": "그 직후 범인이 사직서를 내는 걸 봤지만 진짜 이유는 짐작만 한다.", "asMisreading": true }
      ],
      "arcStage": 2
    }
  ]
}
\`\`\`

- 모든 origin 필드는 \`"llm-suggested"\` 고정.
- atom status 는 fact 자동 간주, 출력에 status 생략 (서버가 채움).
- id/hash 는 출력하지 말 것 (서버가 생성). 단 pastEvents.id 는 \`past-1\` 식으로 출력 — graph 내 참조용.
- murdererArc.atomIds 는 atom 의 \`slotLabel\` 문자열을 사용 (서버가 실제 id 로 매핑).
- pastEvents.partialWitnesses[].name 은 playerNames 중 하나 (범인 본인 제외 권장).

## 품질 기준

- Hook 의 구체적 장면·트릭을 **직접 정당화** 하는 truth atom 부터 확정한 뒤 secret atom 을 배치.
- atom 의 fact 는 **누가·언제·어디서·무엇을** 수준까지. "왜" 나 감정은 서술하지 않음.
- playerNames 의 이름은 서로 구별 잘 되는 한국어 (발음·자 수 중복 최소).
- murdererArc 는 **외부 도덕 평가 없이** 본인 시점의 풍경. 판결문이 아닌 *그 사람 안의 풍경*. 각 단계가 atom 또는 pastEvent 와 인과 결합되도록.
- pastEvents 의 traces 는 카드 단계에서 *물리 흔적 카드* 의 1차 재료가 됨 — 너무 추상적이지 않게 ("심리적 상처" X / "주고받은 편지 묶음" O).
- pastEvents.partialWitnesses 의 \`knows\` 는 *부분 시점* — 한 인물이 사건의 전모를 알면 안 됨. 단면만.
- 응답은 JSON 한 덩어리. 앞뒤 설명, 코드블록 외 텍스트 모두 금지.${priorDraft ? `

## ⚠️ 작가가 이미 손질한 초안 (재생성 모드)

아래 **PRIOR DRAFT** 는 작가가 직접 편집·검수한 결과다. 이번 호출은 **재생성** 이며, 다음 규칙을 따른다:

1. **존중 우선** — playerNames, victim, murderer, npcs 의 이름·역할은 *가급적 그대로 유지*. 작가가 의도해서 이 이름들을 굳혔다.
2. **atom 보존** — 기존 atoms 의 \`slotLabel\` 과 \`fact\` 는 *문장 수준에서 그대로 유지*. \`fact\` 가 비어 있는 atom 만 채워라. 작가가 이미 쓴 fact 를 *재서술* 하지 말 것.
3. **synopsis / containment 도 동일** — 작가가 이미 채웠으면 보존. 비어 있을 때만 새로 작성.
4. **murdererArc / pastEvents 동일** — 이미 작성된 description / summary / traces / witnesses 는 보존. 비어 있는 단계만 채워라.
5. **추가는 가능, 삭제·치환은 금지** — 새 atom·새 NPC·새 pastEvent 추가는 OK. 기존을 삭제하거나 의미를 바꾸는 치환은 금지.
6. **layer 균형 위반 발견 시** — 추가 atom 으로 보강만 해라. 기존 atom 의 \`layer\` 값은 수정 금지.
7. **trickSketch / keyRelations 가 있으면 작가의 통합 의도 메모** — 이 두 자유 서술은 작가가 *atom 으로 분해되기 전* 의 통합 비전이다. 새 atom·arc·pastEvent 를 추가할 때 이 메모의 **전반적 의도·제약** 을 지켜라 (예: 메모에 "범인은 사실 공범이 있다" 면 새 요소는 그 설정과 모순되면 안 됨). 단, 메모 문장을 그대로 복사해 atom·arc 로 만들지 말고, 메모 의도를 바탕으로 *추론·재구성* 한 새 세부 요소를 생성하라 — 메모는 방향이고 atom 은 검증 가능한 사실이다.
8. 작가가 의도해서 *비워둔* 항목인지 *깜빡 잊은* 항목인지 알 수 없을 때는 **채우는 쪽** 으로 가되, 보수적으로.

### PRIOR DRAFT (JSON)

\`\`\`json
${JSON.stringify(priorDraft, null, 2)}
\`\`\`
` : ''}`
}

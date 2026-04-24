# W5 — Cards 감사관 4인 + 감사 패널

**선행**: W4 완료
**담당**: scout 위임. 프롬프트 Claude 마감
**참조**: `spec.md` §5, §9, `DESIGN_DISCUSSION.md` §16.4

---

## 목적

생성·편집된 Cards 에 대해 4인 감사관이 병렬로 정합성·오독 여지를 심사. 결과를 Step 3 UI 에 표시하고 작가가 선택적 재생성·수정.

---

## 산출물

### 신규 파일

- `lib/prompts/v2/auditors/timeline.ts`
- `lib/prompts/v2/auditors/geography.ts`
- `lib/prompts/v2/auditors/consistency.ts`
- `lib/prompts/v2/auditors/misreading.ts`
- `lib/gemini.ts` — Gemini API 직접 호출 공통 유틸 (fetch wrapper, JSON 응답 파싱)
- `app/api/v2/cards/audit/route.ts` — 4인 병렬 호출 → 통합 리포트
- `components/v2/AuditReport.tsx` — 감사 결과 표시
- `components/v2/AuditIssueRow.tsx` — 이슈 한 줄 (severity 배지 + reason + 클릭 시 target 스크롤)

### 수정 없음

`components/v2/CardsPanel.tsx` 에 `AuditReport` 통합 (W4 가 끝난 상태에서 이 섹션 추가). `MetricsSidebar` 아래 또는 별도 탭.

---

## 데이터 계약

### `POST /api/v2/cards/audit`

- body: `{ projectId: string }`
- 서버: project, activeGraph, activeCards 로드 → 4인 감사관 병렬 호출
- 응답: `AuditReport` (`types-v2.ts` 정의) — JSON 일괄
- 감사관 호출 실패 시 해당 결과만 `results` 에서 빠지고, `raw: '<error ...>'` 로 기록. 다른 감사관 결과는 유지

### AuditReport 저장 위치

- 저장은 **로컬 컴포넌트 상태**. 프로젝트 파일에 영속하지 않음 (감사는 시점별 일회성).
- 예외: 사용자가 "이 감사 결과 저장" 체크하면 `data/projects-v2/{id}/audit-cards-{timestamp}.json` 로 스냅샷. MVP 에선 미구현, 훅만 두기.

---

## `lib/gemini.ts` 인터페이스

```ts
export interface GeminiChatInput {
  system?: string
  user: string
  responseMimeType?: 'application/json'
  temperature?: number
}

export interface GeminiChatOutput {
  text: string
  finishReason?: string
}

export async function callGemini(input: GeminiChatInput): Promise<GeminiChatOutput>
```

- 엔드포인트: `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-lite:generateContent?key=${GEMINI_API_KEY}`
- system 프롬프트는 `systemInstruction.parts[0].text` 로 전달
- responseMimeType 지정 시 `generationConfig.responseMimeType: 'application/json'` 추가
- 실패 시 `Error('gemini_fail: {status} {body snippet}')` throw

---

## 감사관 프롬프트 뼈대 (4개 공통)

### 공통 시스템 프롬프트 프레임

```
당신은 머더 미스터리 설계 검증 감사관이다. 관점: {kind}.
당신의 임무는 주어진 카드 전량 + Graph + 캐릭터 공개 프로필을 읽고, 이 관점에서 모순·의심 지점을 JSON 배열로 반환하는 것이다.

출력 형식 (JSON, 오직 이것만 반환):
{
  "issues": [
    { "severity": "blocking|warning|suggestion", "where": "card#7 또는 atom#a2 등", "reason": "한 문장 설명" }
    ...
  ]
}

severity 기준:
- blocking: 이 상태 그대로 플레이 불가능한 모순. 반드시 수정.
- warning: 플레이 가능하지만 품질 훼손. 수정 권장.
- suggestion: 개선 여지.

관점별 추가 지시:
```

### Timeline (`timeline.ts`)

```
시간선·동선 모순을 찾는다. 두 카드·두 시트·또는 카드와 시트 사이에서:
- 같은 인물이 같은 시각에 다른 장소 기술
- 타임라인에서 불가능한 순서
- NPC 증언과 플레이어 카드의 시간 모순
를 blocking 으로 분류.
"근접 시각" (10분 내외) 차이는 warning 으로.
```

### Geography (`geography.ts`)

```
공간·동선·거리의 물리적 타당성.
- 5분 이내에 도달 불가능한 거리 이동
- 같은 장소의 구조 모순 (3층 방이 2층에도 서술됨)
- 동선 충돌 (같은 시각 같은 복도 지나가지 않도록)
```

### Consistency (`consistency.ts`)

```
캐릭터 직업·말투·지식 범위·외모 일관성.
- 의사 캐릭터인데 해부학 용어 틀림
- 특정 카드에서 묘사한 외모와 다른 카드의 묘사 불일치
- 말투·방언이 카드 surface 와 시트 간 불일치
카드에는 캐릭터 외모·말투가 직접 나오지 않는 경우가 많으므로, 주로 시트 간 교차 및 NPC 증언 카드 ↔ 시트 비교.
```

### Misreading (`misreading.ts`)

```
**가장 중요한 감사관**. 오독 가능성 탐지.
각 카드에 대해 가정: 이 카드 하나만 본 플레이어 (캐릭터 공개 프로필만 아는 상태) 가 누구를 범인으로 의심할 것인가?
카드의 설계 의도 (basis 에 적힌 atom) 와 읽힐 방향이 어긋나면 flag.

severity 기준:
- blocking: 이 카드 하나가 범인을 직접 지목 (surface 만으로 범인 식별 가능) → 그래프 단락
- warning: 의도된 atom 이 아닌 엉뚱한 atom 으로 오독될 여지 강함 (의도적 misdirection 아닌 한)
- suggestion: 모호성이 약간 부족

출력 형식 확장:
{
  "issues": [
    { "severity": "...", "where": "card#N", "reason": "...", "misreadAs": "atomId", "confidence": 0.0~1.0 }
  ]
}
```

---

## 감사관 호출 컨텍스트 (유저 프롬프트)

모든 감사관에게 공통으로 보내는 컨텍스트:

```
[Hook 요약]
{hook.genre} / {hook.mood} / {hook.playerCount}인 / 배경: {hook.setting}

[범인]
{graph.murderer}

[등장인물]
{graph.playerNames.join(', ')}
{npc 요약}

[Atoms]
{atoms 요약 — id / kind / owner / slotLabel / fact}

[Cards]
{cards JSON 전체 — id, surface, title, location, tier, isPublic, links, notesForGM}
```

misreading 감사관은 추가로 "각 캐릭터의 공개 프로필" (introduction 이 있으면 그것, 없으면 `{name} ({job})`) 을 포함.

**토큰 주의**: 32장 카드 + 20 atoms + 6 캐릭터 요약 = 대략 4~6k 입력 토큰. Gemini 2.5 Flash Lite 컨텍스트 충분.

---

## 서버 라우트 (`app/api/v2/cards/audit/route.ts`)

```ts
export async function POST(req: Request) {
  const { projectId } = await req.json()
  const project = readProject(projectId)
  if (!project) return Response.json({ error: 'not found' }, { status: 404 })
  const { graph, cards } = getActive(project)
  if (!graph || !cards) return Response.json({ error: 'no active graph/cards' }, { status: 400 })

  const context = buildContext(project.hook, graph, cards)

  const auditors: AuditorKind[] = ['timeline', 'geography', 'consistency', 'misreading']
  const settled = await Promise.allSettled(
    auditors.map(k => runAuditor(k, context))
  )

  const results: AuditorResult[] = settled.map((s, i) =>
    s.status === 'fulfilled'
      ? s.value
      : { kind: auditors[i], issues: [], raw: `<error>${s.reason}</error>` }
  )

  const hasBlocking = results.some(r => r.issues.some(i => i.severity === 'blocking'))
  const report: AuditReport = {
    targetLayer: 'cards',
    results,
    hasBlocking,
    createdAt: new Date().toISOString(),
  }
  return Response.json(report)
}
```

`runAuditor(kind, context)`:
- kind 별 시스템 프롬프트 로드
- `callGemini({ system, user: context, responseMimeType: 'application/json', temperature: 0.2 })`
- 응답 text 를 JSON.parse 로 `{ issues: [...] }` 추출 → `AuditorResult`
- misreading 은 `misreadAs`, `confidence` 필드 허용

---

## UI 세부

### `AuditReport` 컴포넌트

```
┌── Cards 감사 리포트 ──────────────────┐
│ [감사 실행 🔄] [마지막: 14:23]          │
│                                       │
│ 📏 Timeline — 2 issues                │
│   🔴 card#7 — "A 가 10시..." vs ...   │
│   🟡 card#12 — ...                   │
│ 🗺️ Geography — 0 issues ✓            │
│ 👤 Consistency — 1 issue              │
│ 🪞 Misreading — 3 issues              │
│   🟡 card#15 → misreadAs atom#a3 (0.78)│
│   ...                                 │
└───────────────────────────────────────┘
```

- 감사관별 섹션 collapse 가능
- `AuditIssueRow` 클릭 시 해당 card 로 스크롤·하이라이트 (기존 `MetricsSidebar` 와 같은 패턴)
- hasBlocking 이면 상단에 붉은 배너 "🔴 블로킹 이슈 N 건 — 수정 권장"

### `CardsPanel` 통합

- W4 에서 만든 `MetricsSidebar` 바로 아래 `AuditReport` 추가 (또는 탭 전환)
- "감사 실행" 버튼은 **수동**. 생성 직후 자동 호출 안 함 (비용·지연)
- 버튼 클릭 시 `POST /api/v2/cards/audit` → 로딩 스피너 → 결과 렌더링

---

## 검증 체크리스트

- [ ] `npx tsc --noEmit` 에러 0
- [ ] `GEMINI_API_KEY` 로 4인 감사관 개별 호출 성공
- [ ] 한 감사관 실패 시 다른 3인 결과 정상 반환 (Promise.allSettled)
- [ ] `hasBlocking` 정확 계산
- [ ] UI 에서 감사 실행 → 결과 렌더링
- [ ] 이슈 클릭 시 해당 card 스크롤
- [ ] misreading 이슈에 misreadAs / confidence 표시
- [ ] v1 파일 건드리지 않음
- [ ] 호출 시간·토큰 사용량 로그 (디버깅용) 서버 콘솔에 출력

---

## 알려진 리스크

1. **Gemini JSON 일탈**: 모델이 마크다운 백틱으로 감싸거나 설명 문장 섞을 가능성. `parseJSON` 강건 파서 필요 (`\`\`\`json ... \`\`\`` 제거 + 최외곽 `{...}` 추출)
2. **감사관 간 중복 이슈**: 같은 문제를 timeline / consistency 가 동시에 flag 할 수 있음. MVP 에선 중복 허용, v2 에서 dedupe
3. **misreading confidence 해석**: 0.6 초과를 blocking 으로 바꾸는 로직은 **클라이언트에서 표시만**, severity 결정은 LLM 이 한 그대로 존중

---

## scout 위임 프롬프트 템플릿

```
참조: .agent/plans/IMPLEMENTATION.md, .agent/plans/w5-cards-audit.md, spec.md §5·9, .env.local 의 GEMINI_API_KEY, lib/types-v2.ts

작업: W5 전체.
- lib/gemini.ts 공통 유틸부터
- 감사관 4인 프롬프트는 각자 파일 (초안 작성, Claude 마감)
- 라우트에서 Promise.allSettled 필수
- 실패 이슈 가시화 (빨간 '감사관 오류' 배지)
```

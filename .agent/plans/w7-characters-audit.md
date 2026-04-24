# W7 — Characters 감사관 + 2패스 패치

**선행**: W6 완료
**담당**: scout 위임. 프롬프트 Claude 마감
**참조**: `spec.md` §5.1, `DESIGN_DISCUSSION.md` §16.4·§16.8

---

## 목적

1패스에서 병렬 생성된 캐릭터 시트 간 교차 참조 모순을 감사관이 탐지 → 모순이 있는 시트만 선택적으로 패치.

---

## 산출물

### 신규 파일

- `app/api/v2/characters/audit/route.ts` — Timeline + Geography + Consistency (3인, misreading 제외)
- `app/api/v2/characters/patch/route.ts` — 개별 시트 최소 수정
- `lib/prompts/v2/characterPatch.ts` — 패치 프롬프트
- `components/v2/CharacterAuditReport.tsx` — 감사 결과 + 선택 패치 UI

### W5 에서 만든 `lib/gemini.ts`, 감사관 프롬프트 3종 재사용

W5 의 `timeline.ts`, `geography.ts`, `consistency.ts` 프롬프트에 **캐릭터 시트 감사** 분기 추가. 즉 `buildContext` 가 cards 모드 / characters 모드를 받도록 확장. W5 에서 미리 구조화해두면 W7 에서 수정 최소.

---

## 데이터 계약

### `POST /api/v2/characters/audit`

- body: `{ projectId: string }`
- 서버: active graph·cards·characters 전부 로드 → 3인 감사관 병렬 호출
- 응답: `AuditReport` (targetLayer: 'characters')
- misreading 은 이 단계에서 호출하지 않음 (카드는 고정이므로)

### `POST /api/v2/characters/patch`

- body: `{ projectId: string; characterName: string; issues: AuditIssue[] }`
- 서버: 해당 캐릭터 시트 + 관련 issues 를 프롬프트에 넣고 OpenRouter 스트리밍
- 응답: SSE → 완료 시 `{ type: 'done', sheet: CharacterSheet }`
- 클라이언트: 수신 후 `PATCH op:'update-character'` 로 저장

---

## 감사관 컨텍스트 (cards 모드 vs characters 모드)

`lib/prompts/v2/auditors/context.ts` (W5 에서 만든 또는 여기서 분리) 에 `buildAuditContext(mode, project)`:

```ts
type AuditMode = 'cards' | 'characters'

function buildAuditContext(mode: AuditMode, project: ScenarioProject): string {
  const base = buildBaseContext(project)   // hook·atoms·graph 요약
  if (mode === 'cards') {
    return base + '\n\n[Cards]\n' + formatCards(activeCards)
    // misreading 용 공개 프로필도 포함
  }
  return base + '\n\n[Cards 요약]\n' + formatCards(activeCards, { briefSurface: true })
    + '\n\n[Character Sheets]\n' + formatSheets(activeCharacters)
}
```

characters 모드는 카드 surface 를 축약해서 토큰 절약 (제목·링크만). 시트 전량이 main payload.

---

## 패치 프롬프트 (`characterPatch.ts`)

### 시스템 프롬프트

```
당신은 머더 미스터리 캐릭터 시트 정합 수정자다.
입력: 원 시트 + 관련 이슈 목록.
임무: 원 시트의 톤·분위기를 최대한 유지하며 이슈들을 해결하는 최소 수정을 반환.

규칙:
- Fact 는 절대 바꾸지 않는다 (secrets[].atomId, isMurderer, name, job 고정)
- Narrative 필드 (background, dayOf, alibi, relationships, introduction) 만 수정
- 문체·어휘·분량은 유지
- 수정 범위를 이슈 해결에 필요한 최소로 제한

출력 형식: 전체 CharacterSheet JSON (수정된 필드 포함). 오직 JSON.
```

### 유저 프롬프트

```
[원 시트]
{sheet JSON}

[Graph 요약]
{범인·피해자·atoms 요약}

[카드 요약]
{cards 요약}

[해결할 이슈]
{issues.map(i => `- [${i.severity}] ${i.where}: ${i.reason}`).join('\n')}

위 이슈를 해결하는 최소 수정 시트를 반환하라.
```

---

## UI 세부 (`CharacterAuditReport`)

Step 4 탭 "전체 요약" 하단 또는 각 캐릭터 탭 우측에 감사 리포트 표시.

```
┌── Characters 감사 리포트 ──────────────┐
│ [감사 실행 🔄] [마지막: ...]             │
│                                         │
│ 📏 Timeline — 1 issue                   │
│   🔴 character:이수민.dayOf — 10시 차고 │
│      언급이 박준하 dayOf 와 충돌         │
│   [이수민 패치] [박준하 패치]            │
│                                         │
│ 🗺️ Geography — 0 issues ✓              │
│ 👤 Consistency — 2 issues               │
│   🟡 character:김지훈.alibi — ...       │
└─────────────────────────────────────────┘
```

### 패치 흐름

1. 각 이슈 행에 "영향 캐릭터 패치" 버튼 — 이슈의 `where` 에서 캐릭터 이름 파싱
2. 한 캐릭터에 여러 이슈가 걸려있으면 모두 묶어서 한 번의 패치 요청
3. 클릭 시 `/api/v2/characters/patch` 호출 → 스트리밍 수신 → 해당 탭에 새 내용 적용
4. 적용 후 "[패치 적용됨 ✓]" 배지, 재감사 권장 배너

### 일괄 패치

상단 "[모든 블로킹 이슈 자동 패치]" 버튼 — 캐릭터별로 그룹화 후 순차 호출 (병렬은 같은 프로젝트 파일 동시 쓰기 레이스 때문에 주의. MVP 에선 순차).

---

## 검증 체크리스트

- [ ] `npx tsc --noEmit` 에러 0
- [ ] `/api/v2/characters/audit` 3인 감사관 병렬 호출 성공
- [ ] `/api/v2/characters/patch` 스트리밍 → 완료 시 CharacterSheet JSON 유효
- [ ] Fact 불변 검증: 패치 후 secrets[].atomId 와 isMurderer 가 원본과 같은지 서버측 확인. 다르면 패치 거부
- [ ] 패치 후 해당 캐릭터 탭에 반영, hash 변경
- [ ] v1 파일 건드리지 않음

---

## 알려진 리스크

1. **Fact 침해 패치**: LLM 이 Narrative 만 건드리라는 지시를 어기고 secrets 나 isMurderer 를 바꿀 수 있음. 서버측 하드 가드 필수 — 원본의 불변 필드를 강제 복원
2. **이슈 해결 충돌**: A 캐릭터의 이슈를 해결하면서 B 캐릭터 시트와의 새 모순 생성 가능. 재감사 권장 배너로 안내
3. **순차 일괄 패치 지연**: 6명 모두 이슈 있으면 순차 6회 스트리밍 → 느림. 진행률 바 표시로 UX 보완

---

## scout 위임 프롬프트 템플릿

```
참조: .agent/plans/IMPLEMENTATION.md, .agent/plans/w7-characters-audit.md, spec.md §5.1, W5 산출물 (감사관 프롬프트 재사용)

작업: W7 전체.
- buildAuditContext 가 cards/characters 모드 분기
- patch 라우트에서 서버측 Fact 불변 하드 가드
- 일괄 패치는 순차
- 프롬프트 초안만
```

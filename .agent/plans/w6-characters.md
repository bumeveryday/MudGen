# W6 — Characters 1패스 + Step 4 UI

**선행**: W4 완료
**담당**: scout 위임. 프롬프트 Claude 마감
**참조**: `spec.md` §3.4, §4, §8 (Step 4), `DESIGN_DISCUSSION.md` §16.3 (atom 3층), §16.8 (2패스)

---

## 목적

Cards 가 확정된 상태에서 각 플레이어 캐릭터의 Narrative (1인칭 서사) 를 **병렬로 독립 생성**. 이 단계는 1패스만. 교차 참조 모순 해결은 W7 에서 2패스로.

---

## 산출물

### 신규 파일

- `lib/prompts/v2/characterGen.ts` — 캐릭터 1인 Narrative 생성 프롬프트
- `app/api/v2/characters/generate/route.ts` — N 캐릭터 병렬 스트리밍
- `components/v2/CharactersPanel.tsx` — Step 4 레이아웃
- `components/v2/CharacterTab.tsx` — 캐릭터 한 명 편집 (탭 내 content)
- `components/v2/CharacterFieldEditor.tsx` — narrative 필드 (background/dayOf/alibi/relationships/introduction) 편집 컴포넌트
- `components/v2/SecretList.tsx`, `components/v2/GoalList.tsx` — 각 캐릭터의 Secret·Goal 편집

### `app/api/v2/projects/[id]/route.ts` 확장

PATCH op 추가:
- `{ op: 'push-characters'; data: Omit<Characters, 'id'|'hash'|'createdAt'|'cardsHash'> }`
- `{ op: 'update-character'; sheetIndex: number; patch: Partial<CharacterSheet> }`

`update-character` 는 active characters 를 mutate (history push 없음). `lib/projectStore.ts` 에 `mutateActiveCharacters` 헬퍼 추가.

---

## 데이터 계약

### `POST /api/v2/characters/generate`

- body: `{ projectId: string }`
- 서버 흐름:
  1. project, active graph·cards 로드
  2. 각 플레이어 캐릭터에 대해 병렬 호출 (Promise.all)
  3. 모든 캐릭터 완료 후 `pushCharacters` 로 저장
  4. 응답: SSE 스트리밍. 캐릭터별 delta 는 `{ type: 'delta', name, text }`. 캐릭터 하나 완료 시 `{ type: 'character-done', sheet }`. 전체 완료 시 `{ type: 'done', characters: CharactersDraft }`
- 대안: 서버에서 N 개 OpenRouter 요청을 동시에 열고, 각 청크를 `name` 태그로 다중화해서 하나의 SSE 스트림으로 뱉음. 클라이언트는 `name` 별로 텍스트 누적

**단순화 선택**: 병렬 요청이지만 **응답은 명별 개별 fetch** 로 할 수도 있음. 즉 클라이언트가 캐릭터 수만큼 `fetch /api/v2/characters/generate?name={name}` 을 열어 각자 스트리밍 수신. 구현 난이도↓, UX 적절 (탭별 스피너).

> **결정**: 클라이언트 측 병렬 fetch. 라우트는 single-character 입력을 받아 하나의 SSE 반환. Query param `?name={name}` 또는 body `{ projectId, characterName }`.
>
> 마지막에 모든 스트림 완료 후 클라이언트가 종합해서 `PATCH op:'push-characters'` 로 저장.

수정된 라우트 계약:
- `POST /api/v2/characters/generate` body `{ projectId, characterName }` → SSE 스트리밍 → 하나의 CharacterSheet draft

### 저장 흐름

- 클라이언트: N 개 fetch 병렬 → 전부 완료되면 `sheets` 배열 구성 → `PATCH op:'push-characters' data:{ sheets }` 1회
- 서버: `pushCharacters` 로 저장

---

## 프롬프트 설계 (`characterGen.ts`)

### 시스템 프롬프트

```
당신은 머더 미스터리 캐릭터 시트 작가다. 역할: 한 명의 캐릭터에 대한 1인칭 Narrative 를 작성한다.
Fact (사실 골자) 는 이미 확정되어 있다. 당신의 임무는 사실을 부드럽게 감싸는 서사·감정·말투·거짓말의 결을 만드는 것이다.

출력 형식 (JSON, 오직 이것만):
{
  "name": "...",
  "job": "...",
  "isMurderer": true|false,
  "background": "500자 이상 1인칭 — 비밀이 만들어진 배경·피해자와의 과거·현재의 압박",
  "dayOf": "500자 이상 1인칭 — 사건 당일 시간 순서 실제 행적. 범인은 범행·증거 인멸 포함",
  "relationships": "각 등장인물에 대한 이 캐릭터의 시각·편견·오해",
  "alibi": "이 캐릭터가 다른 플레이어에게 말할 알리바이 (dayOf 와 다를 수 있음, 범인은 반드시 다름)",
  "secrets": [ { "content": "비밀 문장", "points": 3, "atomId": "a2" } ],
  "goals": [ { "content": "목표 문장", "points": 2 } ],
  "introduction": "공개 가능한 자기소개 2~3문장"
}

규칙:
- secrets[] 의 atomId 는 주어진 atom 목록 중 owner === 이 캐릭터 인 것을 모두 포함
- Fact 를 배반하지 말 것 (사실 골자는 불변)
- 카드 surface 와 모순되지 말 것 (카드에 "차고 문이 10시에 열렸다" 있으면 당일 행적도 10시 차고 방문과 정합)
- 범인은 범행 동선을 `dayOf` 에 반드시 포함하되, `alibi` 에서는 생략하거나 거짓
```

### 유저 프롬프트

```
[Hook 요약]
{hook.setting} / {hook.mood}

[이 캐릭터]
이름: {characterName}
직업: {job from graph.playerNames index 매핑 또는 추정}
범인 여부: {characterName === graph.murderer}

[이 캐릭터가 보유한 Fact]
{atoms.filter(a => a.owner === characterName).map(a => `- ${a.slotLabel}: ${a.fact}`).join('\n')}
{공통 truth atoms 중 이 캐릭터가 알 만한 것 일부 — 동기/방법 정도. 단 범인이 아니면 범인의 동기 상세는 모르게}

[카드 surface 중 이 캐릭터 관련 부분]
{cards.filter(c => c.relevantChar === characterName || c.links.some(l => atoms.find(a => a.id === l.atomId)?.owner === characterName)).map(c => `- ${c.title} / ${c.location}: ${c.surface}`).join('\n')}

[다른 등장인물]
{graph.playerNames.filter(n => n !== characterName).join(', ')}

위 정보를 기반으로 {characterName} 의 캐릭터 시트 JSON 을 생성하라.
```

**Fact 노출 정책 (중요)**:
- 범인: 모든 truth atom + 자기 secret + 일부 타 캐릭터 secret 인지 가능 (범행 계획 상)
- 비범인: 자기 secret + (선택) "이 캐릭터가 알 만한 공용 사실" 일부. 범인의 secret·동기는 모름
- 이 정책은 `lib/prompts/v2/factDisclosure.ts` 에 헬퍼로 분리 권장

---

## UI 세부 — Step 4 (`CharactersPanel`)

### 레이아웃

```
[탭: 전체 요약 | 이수민 | 박준하 | ... ]

─ 전체 요약 탭 ───────────────────
 캐릭터 목록 표 (이름/직업/범인/비밀 수/목표 수)
 [전체 재생성] [감사 실행 (W7)]

─ 캐릭터 탭 ─────────────────────
 이름 / 직업 / isMurderer 토글
 background (textarea, 500자+ 경고)
 dayOf (textarea)
 alibi / relationships (textarea)
 SecretList + GoalList (인라인)
 introduction (textarea)
 [이 캐릭터만 재생성]
```

### 생성 흐름

- Step 4 진입 시 active characters 없으면 "캐릭터 생성" 버튼 노출
- 클릭 시 N 개 병렬 fetch 스트리밍 시작. 탭마다 "생성 중..." 스피너
- 완료되면 각 탭에 내용 채워지고 `pushCharacters` 호출

### 편집 정책

- Fact 는 **직접 편집 불가** (lock 배지). 수정하려면 Graph 탭으로 이동 필요
- Narrative 필드만 편집 가능
- Secret content 는 편집 가능 (narrative 투사). atomId 변경 불가
- 편집 시 `update-character` PATCH → hash 재계산 → characters stale 로 이어질 수 있음

### 감사관 호출 (W7)

이 단계에선 placeholder 버튼만. W7 에서 라우트·UI 활성화.

---

## 검증 체크리스트

- [ ] `npx tsc --noEmit` 에러 0
- [ ] Step 4 에서 N 명 캐릭터 병렬 스트리밍 → 각 탭에 실시간 반영
- [ ] 완료 후 `pushCharacters` 저장 (`charactersHistory[0]`)
- [ ] 각 캐릭터의 secrets[].atomId 가 graph 의 실제 atom id 와 매칭
- [ ] isMurderer=true 인 캐릭터의 alibi 가 dayOf 와 다름 (생성 검증 — 통과 실패 시 경고만)
- [ ] `update-character` PATCH 동작
- [ ] v1 파일 건드리지 않음

---

## 알려진 리스크

1. **병렬 fetch 비용**: 캐릭터 6명이면 동시 6 스트림. OpenRouter rate limit 모니터링 필요. 초과 시 큐잉 로직 추가 (v2)
2. **Fact 노출 정책 오류**: 비범인이 범인 동기를 알게 되면 게임 성립 불가. 프롬프트에서 명시하되 검증은 W7 Consistency 감사관
3. **secrets[].atomId 매핑**: LLM 이 atom id 를 틀리게 쓸 가능성. 검증: 응답 수신 후 서버에서 atomId 유효성 체크. 유효하지 않으면 해당 Secret 제거 + 경고 로그

---

## scout 위임 프롬프트 템플릿

```
참조: .agent/plans/IMPLEMENTATION.md, .agent/plans/w6-characters.md, spec.md §3.4·4·8, lib/types-v2.ts, lib/projectStore.ts

작업: W6 전체.
- 캐릭터별 개별 SSE 엔드포인트 방식
- Fact 노출 정책 헬퍼 분리
- secrets[].atomId 서버측 유효성 검증
- 프롬프트 초안만. Claude 마감
```

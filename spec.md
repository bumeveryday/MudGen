# 머더 미스터리 생성기 — 재설계 Spec v2

**작성자**: Claude (Architect)
**최종 갱신**: 2026-04-23
**상태**: 재설계 진입. 이 문서는 **target 설계** 를 기술. 구 spec (current 구현 기술) 은 v1 으로 폐기.
**논의 배경**: [`DESIGN_DISCUSSION.md`](./DESIGN_DISCUSSION.md) §16 — 이 문서는 §16 확정사항의 구현 지침 버전.

---

## 1. 설계 철학 (요약)

1. **Hook 은 인간이 쓴다.** 트릭·기믹·살인 방법 같은 창작의 씨앗은 LLM 자동 생성 대상이 아님. 작가가 산문 치료서로 주입.
2. **카드는 제3의 플레이어.** 카드 총합으로 진상을 풀 수 있어야 하고, 한 장 숨겨져도 다른 경로로 닫혀야 함.
3. **생성 > 판정 루프.** LLM 에게 완벽 생성을 강요하지 않음. 생성 → 결정론·LLM 판정 → 패치 사이클로 수렴.
4. **결정론과 LLM 의 분업.** 그래프 구조적 성질은 코드가, 컨텍스트 정합·오독 여지는 LLM 감사관이 판정.
5. **자동 파괴 금지.** 상위 층 수정은 하위 층에 stale 표시만 남기고 멈춤. 재생성은 작가 액션으로.

---

## 2. 핵심 용어

| 용어 | 정의 |
|------|------|
| **Hook** | 작가가 주입한 산문 치료서. 트릭·타블로·관계 압력의 구체적 이미지. |
| **Atom** | 진상·비밀의 단위 조각. 3 상태를 거침 — Slot / Fact / Narrative. |
| **Slot** | atom 의 형식적 자리 ("C 의 비밀 1개"). 빈 상태. |
| **Fact** | atom 의 사실 골자 ("C 가 200만원 횡령, 경리부 장부 흔적"). graph 단계에서 확정. |
| **Narrative** | atom 의 1인칭 서사·감정·거짓말. character 단계에서 채워짐. |
| **Card** | 단서 카드. 하나 이상의 atom 에 `CardLink` 로 연결됨. |
| **CardLink** | 카드 → atom 엣지. role (direct/corroborating/misdirection) + basis + optional `unlockedBy` (second-read). |
| **second-read** | 특정 atom 이 공개된 뒤 카드가 **다른** atom 을 새로 가리키게 되는 조건부 링크. |
| **감사관 (Auditor)** | LLM 판정자. 관점별 4인 (시간선/지리/캐릭터 일관성/오독 가능성). |
| **결정론 검증기** | 그래프 구조를 계산으로 검사. SPOF·커버리지·크리티컬리티 분산 등. |

---

## 3. 데이터 모델

### 3.1 Hook 층 (Layer 1)

```ts
interface Hook {
  id: string
  hash: string                  // 프로베넌스 해시
  createdAt: string

  // 인간 입력
  prose: string                 // 산문 치료서 본문
  setting: string               // 시대·장소
  genre: 'modern' | 'fantasy'
  mood: 'comic' | 'serious' | 'dark'
  playerCount: 4 | 5 | 6
  priority: 'deduction' | 'roleplay' | 'balanced'

  // 작가가 기입한 핵심 의도 (선택)
  trickSketch?: string          // 핵심 트릭 요약
  keyRelations?: string         // 관계 압력
}
```

### 3.2 Graph 층 (Layer 2) — Slot + Fact

```ts
type AtomKind = 'truth' | 'secret'
type AtomStatus = 'slot' | 'fact'  // narrative 는 Character 층에서

interface Atom {
  id: string
  kind: AtomKind
  status: AtomStatus
  owner?: string                // secret 이면 캐릭터 이름. truth 면 undefined
  slotLabel: string             // "살인 동기", "C 의 비밀" 등
  fact?: string                 // status === 'fact' 일 때 사실 골자
  origin: 'author' | 'llm-suggested' | 'author-edited-llm'
}

interface Graph {
  id: string
  hash: string
  hookHash: string              // 상위 층 프로베넌스
  createdAt: string

  atoms: Atom[]

  // 인물 명단 — Hook 의 playerCount 에 맞게 고정
  playerNames: string[]         // 용의자 (= 플레이어 캐릭터)
  victim: { name: string; job: string; description: string }
  npcs: NpcCharacter[]          // 목격자 등 조연

  // 범행 기본 골자 — atom 들로 충분히 유도되지 않는 최상위 메타
  murderer: string              // playerNames 중 하나
  synopsis: string              // 게임 시작 낭독용
  containment: string           // 경찰 없이 자체 조사하는 이유
}

interface NpcCharacter {
  name: string
  role: string
  description: string
  knowledge: string             // GM 전용
}
```

### 3.3 Cards 층 (Layer 3)

```ts
type CardRole = 'direct' | 'corroborating' | 'misdirection'

interface CardLink {
  atomId: string
  role: CardRole
  weight: number                // 0..1 — 이 카드의 atom 지시 강도
  basis: string                 // "이 카드가 이 atom 을 가리키는 이유" (작가 편집 대상)
  unlockedBy?: string           // atomId. 이 atom 이 공개된 후에야 이 링크가 활성화됨 (second-read)
}

interface Card {
  id: string
  number: number
  surface: string               // 플레이어가 읽는 본문 (주어 익명화 권장)
  title: string                 // 탐색 카드일 때 장소에 노출
  location: string
  tags: string[]
  tier: 1 | 2 | 3               // 1 시작 공개 / 2 조사로 획득 / 3 교환 필수
  isPublic: boolean             // 전체공개 여부
  links: CardLink[]
  notesForGM: string            // GM 맥락 (링크 basis 와 별도)
  relevantChar?: string         // GM 참고
}

interface Cards {
  id: string
  hash: string
  graphHash: string
  createdAt: string
  cards: Card[]
}
```

### 3.4 Characters 층 (Layer 4) — Narrative

```ts
interface Secret { content: string; points: number; atomId: string }  // atom 역참조
interface Goal   { content: string; points: number }

interface CharacterSheet {
  name: string
  job: string
  isMurderer: boolean
  background: string            // 1인칭 서사 (narrative)
  dayOf: string                 // 사건 당일 실제 행적 (narrative)
  relationships: string
  alibi: string
  secrets: Secret[]             // atom.owner === name 인 secret atom 들의 narrative 투사
  goals: Goal[]
  introduction: string
}

interface Characters {
  id: string
  hash: string
  cardsHash: string
  createdAt: string
  sheets: CharacterSheet[]
}
```

### 3.5 프로젝트 집합

```ts
interface ScenarioProject {
  id: string
  title: string
  createdAt: string
  updatedAt: string

  hook: Hook
  graphHistory: Graph[]         // 최근 5개
  cardsHistory: Cards[]
  charactersHistory: Characters[]

  // 현재 활성 버전 포인터
  activeGraphId: string
  activeCardsId: string
  activeCharactersId: string
}
```

### 3.6 Stale 판정

```
cards.graphHash !== activeGraph.hash       → cards stale
characters.cardsHash !== activeCards.hash  → characters stale
```

stale 시 UI 배지만 표시. 자동 재생성 없음. 작가가 [재생성] 버튼 누르면 해당 층 이하 전부 재생성.

---

## 4. 생성 파이프라인

```
[1] Input (Hook)
     작가가 산문 치료서 + 기본 설정 입력
           ↓
[2] Graph 초안
     LLM 이 atom slot + Fact 초안 + playerNames + murderer + synopsis 생성
           ↓
     작가 Fact 확정 UI — 항목별 [수락/수정/재생성/삭제] + [수동 추가]
           ↓
[3] Cards
     확정된 Graph 기반 LLM 카드 전량 생성 (links[], basis 포함)
     second-read 카드는 캐릭터별 비밀 1장 기본 + 작가 체크박스 추가
           ↓
     결정론 검증기 → 메트릭 패널 표시
           ↓
     감사관 4인 병렬 호출 → 오독·모순 리스트
           ↓
     작가 [재생성 / 개별 링크 편집 / 무시]
           ↓
[4] Characters (역산 2패스)
     1패스: 각 캐릭터가 자기 Fact 집합을 아는 상태로 Narrative 병렬 생성
     2패스: 감사관 4인 병렬 → 교차 참조 모순 목록 → 모순 있는 캐릭터만 패치
           ↓
[5] Download
     ZIP — 시놉시스 / GM 진상 / 카드 전량 / 캐릭터 × N / 게임 설명서
```

### 4.1 층별 LLM 호출 수 (1회 사이클)

| 단계 | 호출 수 | 모델 |
|------|---------|------|
| Graph 초안 | 1~2 | 생성 모델 |
| Cards 생성 | 1~3 (카드 전량 single-shot 또는 분할) | 생성 모델 |
| Cards 감사관 4인 | 4 (병렬) | 감사 모델 |
| Characters 1패스 | N (= 캐릭터 수, 병렬) | 생성 모델 |
| Characters 감사관 4인 | 4 (병렬) | 감사 모델 |
| Characters 2패스 패치 | 모순 있는 캐릭터 수 | 생성 모델 |
| **합계** | **≈ 15~25** | |

---

## 5. 감사관 (Auditors)

전체 컨텍스트 (현재 층의 산출물 + 상위 층 요약) 를 한 번에 받아 모순·의심 지점을 JSON 리스트로 반환.

| 감사관 | 담당 | 입력 예 | 출력 형식 |
|--------|------|---------|-----------|
| **Timeline** | 시간·동선 모순 | 카드 전량 + 시트 전량 | `{ issues: [{ severity, where, reason }] }` |
| **Geography** | 공간·거리·물리적 타당성 | 〃 | 〃 |
| **Consistency** | 직업·말투·외모·지식 일관성 | 〃 | 〃 |
| **Misreading** | 오독 가능성 — 의도와 다르게 읽힐 여지 | 카드 + 플레이어 캐릭터 공개 프로필 | `{ issues: [{ card, misreadAs: atomId, confidence }] }` |

- `severity`: `blocking | warning | suggestion`
- Misreading 감사관이 기존 §8 의 k=1 엔테일먼트 역할을 흡수.

### 5.1 감사관 호출 조건

- **Cards 단계**: 4인 전부 (카드 전량 + 캐릭터 공개 프로필)
- **Characters 단계**: Timeline + Geography + Consistency (Misreading 은 카드 단계에서만 — 카드는 고정 상태이므로)

---

## 6. 결정론 검증기 (Graph Metrics)

카드 그래프 `Atom ← links → Card ← ownedBy → Character` 위에서 코드로 계산.

### 6.1 Hard 제약 (위반 시 blocking)

- 각 atom 당 독립 경로 ≥ 2 (unlock 무시한 기본 그래프 기준)
- unlock chain (second-read) 사이클 없음
- 고아 카드 없음 (모든 카드는 ≥ 1 개 atom 에 link)

### 6.2 Warning 지표 (임계 기본값 — 실플레이 후 조정)

- direct 단독 해결 atom 비율 ≤ 30%
- 카드별 linked atom 수 평균 1.5 ~ 2.5
- 캐릭터별 독점 크리티컬 atom ≤ 1 (범인 예외)
- 카드 미약도: 제거 시 전체 atom 커버리지 영향 0 → flag
- second-read 카드 수 ≥ (캐릭터 수) — 기본. 작가 추가 시 증가 가능
- unlock chain 깊이 분포 — 단일 atom 공개로 3장 이상 연쇄 unlock 시 flag

### 6.3 구현 위치

`lib/graph/metrics.ts` — 순수 함수. 입력: `{ atoms, cards }`, 출력: `{ hardViolations, warnings }`.

---

## 7. 버전 관리

- 각 층에 프로베넌스 해시 (`hash`) 부여. 상위 층 해시도 보관 (`hookHash`, `graphHash`, `cardsHash`).
- 재생성 시 새 버전 객체 push, `activeXId` 포인터 갱신.
- **history 상한 5개** — 초과 시 가장 오래된 것부터 drop.
- stale 판정: 포인터가 가리키는 상위 층 해시 ≠ 현재 층이 기억하는 상위 해시.
- UI: 각 층에 "최근 버전 이력" 드롭다운. 클릭하면 해당 버전으로 revert.

---

## 8. UI 단계 구성

```
[Step 1: Hook 입력]
  · 산문 치료서 textarea (자유 기술)
  · 기본 설정 폼 (인원·장르·톤·우선순위)
  · 트릭 요약 / 관계 요약 (선택 입력)

[Step 2: Graph 확정]
  · atom 목록 (LLM 초안 로드됨)
  · 항목별: [수락] [수정] [재생성] [삭제] + [수동 atom 추가]
  · 범인 / 피해자 / synopsis / containment 편집
  · NPC 편집
  · [다음 단계로]

[Step 3: Cards 검토]
  · 카드 전량 리스트 (필터·검색)
  · 카드별: surface / title / location / tier / isPublic / links[] / basis / notesForGM
  · links 편집: atomId 선택 + role + weight + basis + unlockedBy 체크박스
  · second-read 체크박스 (작가 임의 지정)
  · 좌측 사이드패널: 결정론 메트릭 + 감사관 리포트
  · [전체 재생성] / [개별 카드 재생성] / [감사관 재호출]

[Step 4: Characters 검토]
  · 탭 UI (캐릭터별)
  · 각 캐릭터 시트 (narrative 편집)
  · 감사관 모순 리스트 + [선택 패치]
  · [2패스 재호출] / [개별 캐릭터 재생성]

[Step 5: Download]
  · ZIP 생성 · 다운로드
  · 파일 구성 — §10
```

### 8.1 stale 표시

각 스텝 탭에 `⚠ stale` 배지. 클릭 시 "상위 층 수정됨. 재생성?" 확인 → 재생성.

### 8.2 이력·버전

각 스텝 상단에 "버전 N / 5 · [이력 열기]". 이력에서 과거 버전 선택 시 해당 스텝 이하 전부 해당 버전 상태로 복원 (하위 stale 발생).

---

## 9. API 라우트

| 라우트 | 메서드 | 요청 | 응답 |
|--------|--------|------|------|
| `/api/graph/draft` | POST | `{ hook }` | SSE 스트리밍 → Graph 초안 |
| `/api/cards/generate` | POST | `{ hook, graph }` | SSE 스트리밍 → Cards |
| `/api/cards/audit` | POST | `{ hook, graph, cards }` | `{ timeline, geography, consistency, misreading }` (4인 병렬) |
| `/api/characters/generate` | POST | `{ hook, graph, cards }` | SSE 스트리밍 × N 캐릭터 |
| `/api/characters/audit` | POST | `{ hook, graph, cards, characters }` | `{ timeline, geography, consistency }` |
| `/api/characters/patch` | POST | `{ ..., issues, targetCharacter }` | SSE 스트리밍 → 패치된 시트 |
| `/api/download` | POST | `{ hook, graph, cards, characters }` | ZIP |
| `/api/projects` | POST/GET | — | `ScenarioProject` / 목록 |
| `/api/projects/[id]` | GET/PATCH | 버전 연산 | `ScenarioProject` |

기존 `/api/generate/skeleton`, `/api/generate/characters`, `/api/generate/clues`, `/api/review`, `/api/fix` 는 **폐기**.

---

## 10. 파일 출력 (ZIP)

1. `시놉시스.txt` — synopsis + containment + 등장인물
2. `GM_진상.txt` — 범인 / atom 전량 (truth + secret) / atom-카드 매핑 / second-read 타이밍 가이드
3. `카드_전체목록.txt` — 카드별 (번호/제목/장소/tier/isPublic/태그/surface/GM비고/links 요약)
4. `캐릭터_[이름].txt` × N
5. `게임설명서.txt` — 규칙서 (카드 수, 배치, 진행, 점수 계산) + second-read 운영 가이드

UTF-8 BOM 유지.

---

## 11. 기술 스택 · 모델 · 환경변수

**스택**: Next.js 15 App Router + Tailwind CSS

**AI 호출**:
- 생성 (Graph/Cards/Characters/Patch): OpenRouter `anthropic/claude-3-5-sonnet-20241022` via native fetch
- 감사관 (Auditors): Gemini API 직접 호출, `gemini-2.5-flash-lite`. 4인 `Promise.all`

**환경변수**:
- `OPENROUTER_API_KEY` — 생성
- `GEMINI_API_KEY` — 감사관

`NEXT_PUBLIC_` prefix 금지. 서버 전용.

**max_tokens**: Graph 4000 / Cards 12000 / Characters 8000 (인당) / Patch 4000

---

## 12. MVP 범위 (구현 진입용)

### MVP — 이번 사이클 (구현 target)

1. **데이터 타입 재정의** (`lib/types.ts`) — §3 스키마 전체
2. **Hook 입력 UI** (Step 1)
3. **Graph 초안 생성 + 확정 UI** (Step 2, `/api/graph/draft`)
4. **결정론 메트릭** (`lib/graph/metrics.ts`, §6 전부)
5. **Cards 생성 + 편집 UI** (Step 3, `/api/cards/generate`)
6. **감사관 4인** (`/api/cards/audit` + `/api/characters/audit`, §5)
7. **Characters 2패스 + 편집 UI** (Step 4, `/api/characters/generate` + `/api/characters/patch`)
8. **프로베넌스 해시 + stale 배지** (§7) — 재생성 버튼만, 이력은 선형 5개
9. **ZIP 다운로드 갱신** (§10 포맷)

### v2 (이후)

- second-read 링크 UI 시각화 (조건부 엣지 그래프 뷰)
- "LLM 제안 건너뛰기" 순수 수동 Fact 입력 모드
- Stale 3액션 (무시 / 보조재작성 추가)
- 분기·병렬 버전
- 토폴로지 템플릿 (쌍둥이 트릭 / 러시안 돌 / 라쇼몽)

### 폐기된 기존 기능 (v1 → v2 전환)

- `/api/generate/skeleton`, `/api/generate/characters`, `/api/generate/clues`, `/api/review`, `/api/fix`
- `Skeleton` 타입 (→ `Graph` + `Atom` 으로 대체)
- `CritiqueResult` 의 페르소나 4인 (DEDUCTION/ROLEPLAY/BALANCE/LITERARY) (→ 감사관 4인으로 대체)
- `ClueCard.gmNote` 단일 필드 (→ `Card.links[].basis` + `notesForGM` 분리)

---

## 13. 팀 위임 지침

- 이 spec 기준으로 scout 에게 MVP §12 순서대로 위임.
- 각 단계 완료 시 감사관 대신 @gemini (성능·코드 품질 리뷰) 호출 — CLAUDE.md 의 트리거 기준 따름.
- 위임 단위는 별도 태스크 문서로 쪼갤 것 (다음 단계).

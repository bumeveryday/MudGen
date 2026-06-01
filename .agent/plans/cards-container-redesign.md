# Cards 파이프라인 재설계 — InvestigationMap 도입

**작성**: 2026-05-04
**상태**: 설계 합의 완료. 구현 착수 전 사용자 최종 승인 1회 필요 (§9 참조).
**전제**: 현재 v2 (Hook → Graph → CardsSkeleton → Cards → Characters → Download) 의 *Cards 두 단계만* 교체. Hook/Graph/Characters/Download 는 그대로.

---

## 0. 한 줄 요약

`CardSkeleton → Cards` 사이에 **InvestigationMap** (시나리오별 동적 컨테이너 맵) 단계를 끼워, 단서가 *물리 객체 단위* 로 묶이게 한다. 그 결과 "같은 핸드폰을 두 번 조사" 같은 컨테이너 모순이 원천 차단되고, 라운드 경제·작가 검수가 한 화면으로 모인다.

---

## 1. 왜 — 현재 구조의 약점

현 Pass 2 (`lib/prompts/cards.ts`) 는 entry 1:1 로 카드를 펼치다 보니:

- entry A(핸드폰 1시 문자), B(핸드폰 3시 문자), C(핸드폰 사진앱) 가 **각자 카드** 로 나옴 → 게임에선 "핸드폰을 3번 조사" 라는 부조리.
- "어떤 컨테이너에 들어 있나" 결정이 surface 작성과 한 콜에 뒤섞여 *부수적으로* 처리됨 → 모델이 전역 시야 없이 같은 위치를 중복 사용.
- 라운드별 추리 압력 분배 개념이 없어, 작가가 게임 흐름을 사후 점검해야 함.
- tier 1/2/3 와 카드 소유 관계가 임의 — 컨테이너 소유 모델로 풀면 자동 도출됨.

---

## 2. 핵심 변화 (한 화면 정리)

| 항목 | 현재 | 변경 후 |
|------|------|---------|
| 단계 수 | Skeleton → Cards (2) | Skeleton → **InvestigationMap** → Cards (3) |
| Card-entry 매핑 | 1:1 강제 | 1:N 허용 (한 컨테이너에 N entry 묶임) |
| 컨테이너 모델 | 없음 (location 자유 텍스트) | `Container` 객체. owner + access 두 축 |
| 라운드 경제 | 없음 | access 속성에서 자동 도출 + roundWeightTargets |
| 카드 수 결정 | 작가 entry 큐레이션 결과 | `GameShape.totalCardTarget` 다이얼 |
| 작가 검수 | Skeleton 1단 | **InvestigationMap 1단** (Skeleton/Cards 자동) |
| 잠금 표현 | `unlockedBy: atomId` 만 | 컨테이너 `access: locked` + `physicalLock` + 선택적 `lockedSurface[]` |

---

## 3. 데이터 모델

### 3.1 신규 — Container

```ts
interface Container {
  id: string                         // 'cont-1' — 후속 단계 strict 참조키
  label: string                      // "박지은의 가방" — 표시용. 후속 단계에서 변경 금지
  owner: string | null               // graph.playerNames 중 1인 또는 null (공용/현장)
  access: 'open' | 'consent' | 'locked' | 'hidden'
  whereItIs: string                  // 자유 텍스트. "거실 짐 더미", "본인 손", "차고 작업대 밑"
  capacity: 'low' | 'med' | 'high'   // 자연스럽게 담을 수 있는 단서 수 (1~2 / 3~4 / 5+)
  hint?: 'device' | 'document' | 'item' | 'fixture' | 'spot' | 'digital' | 'body'
                                     // LLM 분류 보조용. 룰에는 사용 안 함
  physicalLock?: {                   // access === 'locked' 일 때만
    kind: 'pin' | 'password' | 'physical-key' | 'biometric' | 'combination' | 'concealment' | 'decay-process'
    hint?: string                    // GM 메모 — "PIN 4자리, 박지은 생일", 자외선 비춰야 보임 등
  }
  expectedRound?: 1 | 2 | 3 | 4      // 권고 (auditor 비교용, 강제 아님)
}
```

**owner / access 매트릭스**:

| owner | access | 의미 | tier 매핑 |
|-------|--------|------|----------|
| null | open | 누구나 즉시 접근 (현장·공용) | tier 1 후보 |
| null | consent | (드뭄) 공용이지만 동의 필요 | tier 2 |
| null | locked | 공용 잠금 (산장 주인 금고 등) | tier 2 |
| null | hidden | 숨겨져 있음 | tier 2 |
| <name> | open | 본인 물건이지만 공개적 (탁자 위 핸드폰 화면) | tier 1 또는 2 |
| <name> | consent | 본인 동의·교환 필요 | **tier 3** |
| <name> | locked | 본인이 잠가둠 | tier 2 또는 3 |
| <name> | hidden | 본인이 숨겨둠 | tier 3 |

### 3.2 신규 — GameShape

```ts
interface GameShape {
  totalCardTarget: number            // 기본 18, 권장 12~28
  roundCount: 3 | 4                  // 기본 3
  hasDeductionRound: boolean         // 기본 false. true 면 마지막 라운드는 새 카드 없음
  // 자동 도출되며 작가 override 가능
  tier1Count?: number                // 기본 round(totalCardTarget * 0.18)
  tier3Count?: number                // 기본 = playerCount
  containerCount?: number            // 기본 round(totalCardTarget / 2.5)
  roundWeightTargets?: { round: 1|2|3|4; min: number; max?: number }[]
                                     // 기본은 §3.5 프리셋
}
```

### 3.3 신규 — InvestigationMap

```ts
interface InvestigationMap {
  id: string
  hash: string
  graphHash: string                  // 상위 층 프로베넌스
  createdAt: string
  containers: Container[]
  shape: GameShape
}
```

### 3.4 변경 — Card

```ts
interface Card {
  id: string
  number: number
  containerId: string                // 신규 — 이 카드가 속한 컨테이너
  entryIds: string[]                 // 신규 — 1:N. 묶인 skeleton entry 들의 id
  title: string
  surface: string                    // 한 컨테이너 안 단서들을 통합 서술
  location: string                   // container.whereItIs 와 일치 (표시용)
  tags: string[]
  tier: 1 | 2 | 3                    // container 의 owner/access 에서 자동 도출
  isPublic: boolean                  // tier === 1 와 동기
  links: CardLink[]                  // 묶인 entry 들의 atom 합집합
  lockedSurface?: {                  // container.access === 'locked' | 'hidden' 일 때만
    unlockKey: string                // physicalLock.kind 또는 narrativeUnlock atomId
    surface: string                  // 잠금 해제 후 추가로 보이는 본문
    additionalLinks?: CardLink[]     // 잠금 해제 후 활성화되는 link
  }[]
  notesForGM: string
  relevantChar?: string
}
```

`unlockedBy` 는 link 단위로 유지 (다른 카드 발견 후 활성화되는 *추리적* 잠금). 컨테이너의 *물리적* 잠금은 위 `lockedSurface[]` 로 별개 표현.

### 3.5 라운드 weight 임계 프리셋 (코드 상수)

| roundCount | hasDeductionRound | R1 | R2 | R3 | R4 |
|-----------|-------------------|----|----|----|----|
| 3 | false | ≥0.30 | ≥0.60 | ≥0.95 | — |
| 3 | true  | ≥0.30 | ≥0.55 | ≥0.85 | — |
| 4 | false | ≥0.25 | ≥0.50 | ≥0.75 | ≥0.95 |
| 4 | true  | ≥0.25 | ≥0.50 | ≥0.80 | ≥0.80 (R4 = 추리 전용, 추가 X) |

### 3.6 카드 weight 산식

```ts
cardWeight(card) =
  Σ link.weight  for link in card.links
                 if link.role in ['direct', 'corroborating']
                 // misdirection 은 추리 압력에 음의 노이즈라 제외
                 // unlockedBy 가 있는 link 는 시뮬레이션 시점에 unlock 활성화 여부 체크
```

라운드 누적 weight = 그 라운드까지 등장한 모든 카드의 cardWeight 합. atom 별로 중복 합산됨 (3개 카드가 같은 atom 을 0.4 씩 가리키면 누적 1.2 — 이게 추리 압력의 실질).

---

## 4. 파이프라인

```
Hook (작가 입력)
  ↓
Graph (LLM 1콜, 작가 검수)
  ↓
CardsSkeleton (LLM 1콜) ────────── 자동 통과
  ↓
InvestigationMap (LLM 1콜) ─────── ★ 작가 검수 포인트 (GameShape 다이얼 포함)
  ↓
Cards (LLM 1콜) ────────────────── 자동 통과 + auditor
  ↓
Characters (LLM N콜, 변경 없음)
  ↓
Download
```

**InvestigationMap 생성 시점이 Skeleton 후, Cards 전 인 이유**: skeleton 의 entry 가 컨테이너 분류의 *재료* 가 됨. atom 별로 어떤 entry 가 있는지를 알아야 컨테이너 capacity 와 단서 분포가 균형 맞음. 거꾸로 Graph 직후에 만들면 단서 정보 없이 컨테이너만 박는 셈이 되어 capacity 미스매치 발생 가능.

> 단, skeleton 단의 entry.anchor 를 단순 자유 텍스트가 아닌 "후보 컨테이너 hint" 로 약하게 구조화하는 변경은 별개로 검토 가치 있음. 이번 스펙에는 미포함 — entry.anchor 그대로 두고, InvestigationMap 단에서 컨테이너 추출.

---

## 5. 프롬프트 변경

### 5.1 신규 — `lib/prompts/investigationMap.ts`

**입력**: Hook + Graph + CardSkeletonEntry[]
**출력**: `InvestigationMap` (containers + shape 일부 — 작가가 다이얼로 조정)

핵심 룰:
- 시대·환경 정합: Hook.setting 에서 도출 (1980년대면 personal-device 류 제한, 산장이면 furniture 위주가 아닌 짐 위주 등)
- 컨테이너 수 기본: 7±1 (또는 GameShape.containerCount override)
- 모든 atom 이 ≥1 컨테이너의 entry 로 커버되어야 함
- 모든 컨테이너가 ≥1 entry 보유
- capacity 와 entry 수 정합
- 4명 플레이어 각각이 owner 인 컨테이너 ≥1개 (tier 3 보장)

### 5.2 변경 — `lib/prompts/cards.ts`

**입력 추가**: InvestigationMap
**핵심 변경**:
- entry → card 1:1 강제 제거, container → card 1:1 로 변경
- surface 작성 시 한 컨테이너 묶음 entry 들을 **통합 서술** (게임에서 한 번에 보이는 것)
- `lockedSurface[]` 작성 룰 추가 (container.access === 'locked' | 'hidden' 일 때)
- tier 자동 도출 (container.owner/access 매트릭스 §3.1)
- 주어 익명화·basis 작성 등 기존 룰은 유지

### 5.3 변경 — `lib/prompts/cardsSkeleton.ts`

큰 변경 없음. 다만 다음 한 줄 추가:
- "entry 끼리 같은 물리 객체에서 발견될 가능성 (예: 핸드폰 안 여러 메시지) 을 anchor 에 *암시* 만 해라. 컨테이너 결정은 다음 단계에서 한다."

### 5.4 신규 Auditor — `lib/prompts/auditors.ts` 에 추가

- **container coverage**: 모든 atom 이 ≥1 컨테이너의 entry 로 커버되는가
- **capacity 초과**: 컨테이너의 카드 수가 capacity 와 불일치하는가
- **round weight 임계**: 시뮬레이션상 라운드별 누적 weight 가 §3.5 프리셋을 만족하는가
- **atom 누적 weight 임계**: 게임 종료 시점에 모든 atom 의 누적 weight 가 ≥0.8 인가 (추리 가능성)
- **시대·환경 정합**: containers[] 가 Hook.setting 와 모순 없는가

이 중 처음 4개는 결정론 검사 (코드), 마지막 1개만 LLM 판정.

---

## 6. API 변경

### 6.1 신규 — `POST /api/investigation-map/generate`

- body: `{ projectId }`
- 서버: project → active graph + active skeleton → 프롬프트 → OpenRouter 스트리밍
- 응답: SSE delta + `{ type: 'done', map: InvestigationMap }`
- 클라이언트: `PATCH .../projects/[id]` `op: 'push-investigation-map'`

### 6.2 변경 — `POST /api/cards/generate`

- body 에 `mapId` 추가 (생략 시 active map)
- 프롬프트 입력에 InvestigationMap 포함

### 6.3 신규 PATCH op

```ts
type PatchOp =
  | ... 기존
  | { op: 'push-investigation-map'; data: Omit<InvestigationMap, 'id'|'hash'|'createdAt'|'graphHash'> }
  | { op: 'update-game-shape'; patch: Partial<GameShape> }
  | { op: 'update-container'; containerId: string; patch: Partial<Container> }
  | { op: 'add-container'; container: Omit<Container, 'id'> }
  | { op: 'remove-container'; containerId: string }
```

`update-container` / `add-container` / `remove-container` 는 active InvestigationMap 의 in-place 수정 (history push 없음). hash 재계산.

### 6.4 변경 — `lib/projectStore.ts`

```ts
interface ScenarioProject {
  ... 기존
  investigationMapHistory: InvestigationMap[]  // 신규. 5장 상한
  activeInvestigationMapId: string | null      // 신규
}

export function mutateActiveInvestigationMap(
  id: string,
  mutator: (map: InvestigationMap) => InvestigationMap,
): ScenarioProject | null
```

---

## 7. UI 변경

### 7.1 신규 — `components/v2/InvestigationMapReview.tsx`

```
┌────────────────────────────────────────────────────────┐
│ [ Game Shape ]                                         │
│   총 단서 개수:    [—————●——] 18장                        │
│   라운드 수:        ○ 3   ● 4                          │
│   추리 전용 마지막 라운드:  [✓]                            │
│                                                        │
│   ▸ 도출된 분배 보기                                    │
│      tier1: 4 / tier2: 14 / tier3: 4 / 컨테이너 8개   │
│                                                        │
│ [ Investigation Map — 8 containers ]                   │
│   ┌──────────────────┐  ┌──────────────────┐         │
│   │ 박지은의 가방     │  │ 거실 책장 3칸     │         │
│   │ owner: 박지은    │  │ owner: —         │         │
│   │ access: consent  │  │ access: open     │         │
│   │ where: 거실      │  │ where: 거실      │         │
│   │ capacity: med    │  │ capacity: low    │         │
│   │ entries: 3       │  │ entries: 1       │         │
│   │ [편집] [삭제]     │  │ [편집] [삭제]     │         │
│   └──────────────────┘  └──────────────────┘         │
│   ...                                                  │
│   [+ 컨테이너 추가]                                     │
│                                                        │
│ [ 라운드별 누적 weight 목표 ▸ ]                         │
│   R1 ≥ 0.25 / R2 ≥ 0.50 / R3 ≥ 0.75 / R4 ≥ 0.95     │
│   (자동 산출. 펴서 직접 수정 가능)                        │
│                                                        │
│ [ 검증 ]                                                │
│   ✓ 모든 atom 커버됨                                    │
│   ✓ 4명 owner 각자 ≥1 컨테이너                          │
│   ⚠ 컨테이너 5번 capacity=low 에 entry 3개 — 분리 권고  │
│                                                        │
│ [ 다음 단계 (Cards 생성) ]                              │
└────────────────────────────────────────────────────────┘
```

### 7.2 변경 — `components/v2/CardsReview.tsx`

- 카드 표시에 `containerLabel` 추가 — 같은 컨테이너 카드는 *시각적으로 그룹*
- 1:N entry 표시: "이 카드는 entry #3, #5, #8 을 묶습니다"
- `lockedSurface[]` 가 있으면 잠금 단계별 본문 펼침 UI

### 7.3 변경 — `components/v2/CardsSkeletonReview.tsx`

- 단순 anchor 표시 유지 (큰 변경 없음)
- 다음 단계 버튼이 "Cards 생성" → "InvestigationMap 생성" 으로 변경

### 7.4 변경 — `components/v2/StepTabs.tsx`

- 단계 추가: Hook → Graph → Skeleton → **Map** → Cards → Characters → Download

---

## 8. 마이그레이션

단일 사용자 앱이라 호환성 가드 불필요. 기존 v2 데이터는:

- `data/projects-v2/*.json` 에 `investigationMapHistory: []`, `activeInvestigationMapId: null` 추가
- 기존 cards 가 있는 프로젝트는 InvestigationMap 없이 그대로 두되, Cards 재생성 시도 시 "InvestigationMap 먼저 생성" 안내

---

## 9. 구현 착수 전 확인 사항

다음 결정은 위에서 합의됐으나 구현 착수 직전 사용자 한 번 더 확인 필요:

1. **`Container.hint` enum 7종** (device/document/item/fixture/spot/digital/body) — 더 줄일지/늘릴지
2. **`physicalLock.kind` enum 7종** (pin/password/physical-key/biometric/combination/concealment/decay-process) — 충분한지
3. **컨테이너 수 기본 7±1** — 시나리오별 실험 후 조정 여지
4. **라운드 weight 프리셋 4종** (§3.5) — 첫 시나리오 돌려보고 튜닝
5. **`lockedSurface[]` 의 깊이** — 한 컨테이너에 잠금 단계 ≥2 허용? 권장은 1단까지
6. **InvestigationMap 자동 통과 vs 작가 검수 강제** — 현재 설계는 검수 강제. 자동 통과 옵션 둘지

---

## 10. 구현 슬라이스 제안 (착수 시)

순서:
1. **타입** — `lib/types.ts` 에 Container/GameShape/InvestigationMap 추가, Card 변경
2. **상수** — `lib/constants/gameShape.ts` 신규 (라운드 weight 프리셋, tier 도출 매트릭스, capacity 룰)
3. **프롬프트** — `lib/prompts/investigationMap.ts` 신규, `cards.ts` 변경, `auditors.ts` 룰 추가
4. **API** — `app/api/investigation-map/generate/route.ts` 신규, `cards/generate` 변경, `projects/[id]` PATCH op 확장
5. **스토어** — `lib/projectStore.ts` 에 `mutateActiveInvestigationMap` 등 추가
6. **UI** — `InvestigationMapReview.tsx` 신규, `CardsReview` 변경, `StepTabs` 단계 추가
7. **검증 스크립트** — 결정론 auditor (`lib/audit/containers.ts`) 신규
8. **수동 테스트** — 기존 시나리오 1개로 Skeleton → Map → Cards 한 사이클 돌려 검증

각 슬라이스는 독립 commit 단위. 1~2일치 작업.

---

## 11. 미결 / 후속

- **entry.anchor 구조화**: 지금은 자유 텍스트. 컨테이너 후보 hint 까지 미리 받게 skeleton 프롬프트 강화 — 이번 스펙 외, 후속.
- **컨테이너 깊이 2 (parentContainerId)**: "서랍 안 일기장 안 사진" 같은 중첩. 이번엔 깊이 1 만. 필요 입증되면 후속.
- **Coherence Auditor 확장**: 시간선 모순·목격자 모순·접근권 모순 — 이번 컨테이너 모순과 별개로 후속.
- **다운로드 출력에 "조사 맵" 챕터 추가**: PDF/문서에 InvestigationMap 을 게임 시작용 목록으로 노출. `lib/fileGenerator.ts` 후속.
- **플레이어 UX**: 게임 진행 화면에서 InvestigationMap 을 "조사 가능한 것들" 목록으로 직접 노출. UI 후속.

# W3 — 결정론 메트릭 엔진

**선행**: W1 완료
**병렬**: W2 와 동시 진행 가능
**담당**: scout 위임
**참조**: `spec.md` §6, `lib/types-v2.ts` 의 `MetricReport`, `MetricViolation`

---

## 목적

카드 그래프 (`Atom ← links → Card ← ownedBy → Character`) 위에서 결정론적으로 계산 가능한 구조 지표를 산출. LLM 을 전혀 쓰지 않음. 순수 함수 + 명확한 입출력.

---

## 산출물

### 신규 파일

- `lib/graph/metrics.ts` — 메인 엔진
- `lib/graph/metrics.test.mjs` — Node 기본 `node:test` 로 유닛 테스트 (TypeScript 가 아닌 `.mjs` 로 두어 별도 빌드 없이 `node --test` 실행 가능하게)
- `lib/graph/README.md` — 메트릭 정의·임계값 근거 요약 (2~3페이지, 튜닝 시 참조)

### 수정 없음

---

## API 계약

```ts
import type { Atom, Card, Characters, MetricReport } from '@/lib/types-v2'

export interface MetricInput {
  atoms: Atom[]
  cards: Card[]
  characters?: Characters   // 없으면 캐릭터 관련 지표 skip
  playerCount: number
  config?: Partial<MetricConfig>
}

export interface MetricConfig {
  minIndependentPaths: number           // default 2 (hard)
  maxDirectSoloRatio: number            // default 0.30
  cardLinkCountRange: [number, number]  // default [1.0, 3.0] — 평균이 이 범위 안이어야 함
  maxCharacterMonopoly: number          // default 1 (범인 제외)
  minSecondReadCards: number            // default playerCount
  maxUnlockChainDepth: number           // default 2
}

export function analyzeGraph(input: MetricInput): MetricReport
```

`MetricReport` 는 `types-v2.ts` 정의 그대로 사용.

---

## 구현 알고리즘

### 1. 기본 전처리

- `atomById`, `cardById` 맵 생성
- `linksByAtom: Map<atomId, CardLink[]>`, `linksByCard: Map<cardId, CardLink[]>`
- second-read 링크 (`unlockedBy` 가 있는 링크) 는 **기본 그래프 계산에서 제외**. unlock 후 활성화된 상태는 별도 처리

### 2. 고아 카드 (`orphan-card`)

```
for card in cards: if card.links.length === 0 → violation(hard)
```

### 3. 각 atom 당 독립 경로 ≥ 2 (`atom-path-below-2`)

정의: 어떤 atom 을 가리키는 **cards** 의 수 (second-read 제외). 카드가 1장 이하면 위반.
두 경로가 진짜 "독립" 인지는 카드 레벨에서만 판정 (카드 단위 = 플레이어가 각자 집는 단위이므로 카드 개수로 독립성 근사).

```
for atom in atoms where atom.kind === 'truth' 또는 atom.kind === 'secret':
  pathCount = links pointing to atom (excluding unlockedBy).length
  if pathCount < config.minIndependentPaths → violation(hard)
```

**예외**: `misdirection` role 링크는 **카운트에 포함하지 않음** (가짜 경로). `direct` 와 `corroborating` 만 센다.

### 4. Unlock chain 사이클 (`unlock-cycle`)

- `unlockedBy` 링크로 만든 방향 그래프 (atom → atom) 에서 사이클 탐지 (DFS)
- 사이클이 있으면 hard violation

### 5. Direct 단독 해결 atom 비율 (`direct-solo-ratio`)

- atom 이 `direct` 링크로만 해결되는 경우를 카운트. 즉 `corroborating` 링크가 하나도 없는 atom.
- 비율 = (그런 atom 수) / (전체 atom 수)
- config 임계 초과 시 warning

### 6. 카드별 linked atom 수 평균 범위 (`card-link-count-out-of-range`)

- 각 카드의 unique atomId 수 평균
- `[min, max]` 범위 밖이면 warning
- 함께 분산도 기록 (summary 에)

### 7. 캐릭터 독점 크리티컬 atom (`character-monopoly`)

- atom 이 **크리티컬** 이라 함: 그 atom 으로만 식별되는 truth·secret (direct 링크 ≥ 1, 이 atom 이 해결되지 않으면 범인 식별 불가)
- 특정 캐릭터가 소유한 카드 (ownedBy) 로만 가리켜지는 크리티컬 atom 개수 계산
  - MVP 에서는 **카드-캐릭터 ownedBy 매핑 정보가 아직 없다** (카드 소유는 v2 에서 별도 필드로 추가될 가능성). 지금은 `cards[].relevantChar` 또는 `ownedBy` 가 없으면 이 메트릭은 **skip + summary 에 'skipped' 표기**
- 범인은 예외 (범인 1인당 1개 초과 허용)

> **구현 주의**: ownedBy 필드가 v2 스키마에 없으므로 W3 구현 시 이 메트릭은 스켈레톤만 둔다. `characters` 입력이 제공되어 secret atom 의 owner 로 추정 가능할 때만 가동. 카드-캐릭터 owning 설계는 W4 에서 결정될 수 있으니 W3 구현은 ownedBy 부재를 우아하게 skip.

### 8. 카드 미약도 (`card-redundant`)

- 각 카드를 제거했을 때 (1) 어떤 atom 도 '고립'(path < min) 으로 바뀌지 않고 (2) 커버리지 합이 줄지 않으면 redundant
- 대용량엔 비효율적이지만 카드 24~32장이라 O(N²) 무방
- warning

### 9. second-read 카드 수 (`second-read-below-min`)

- `cards.filter(c => c.links.some(l => l.unlockedBy)).length`
- `< config.minSecondReadCards` → warning

### 10. Unlock chain 깊이 (`unlock-chain-too-long`)

- `unlockedBy` DAG 에서 각 시작 atom 으로부터의 longest path depth
- `> config.maxUnlockChainDepth` → warning

### Summary 계산

```
summary = {
  atomCount, cardCount,
  orphanCardCount,
  secondReadCardCount,
  directSoloRatio,
}
```

---

## 테스트 케이스 (`metrics.test.mjs`)

Node `node:test` + `node:assert` 기본. `node --test lib/graph/metrics.test.mjs` 로 실행.

필수 케이스:

1. **정상 그래프**: atom 5, card 10, 각 atom path ≥ 2, 고아 없음 → `hardViolations.length === 0`
2. **고아 카드**: link 0 인 card 1장 → `orphan-card` hard
3. **atom path 미달**: atom 1개가 card 1장에만 걸림 → `atom-path-below-2` hard
4. **unlock cycle**: A.unlockedBy=B, B.unlockedBy=A → `unlock-cycle` hard
5. **direct solo 비율**: 모든 atom 이 direct 만 → warning
6. **second-read 부족**: 0장, playerCount 4 → warning
7. **unlock chain 초과**: depth 3 → warning
8. **config 오버라이드**: `minIndependentPaths: 1` 로 내리면 케이스 3 통과

각 케이스는 fixture 빌더 함수 (`buildAtom(id, kind, ...)`, `buildCard(id, links)`) 로 작성해 가독성 확보.

---

## `lib/graph/README.md` 내용

1. 각 메트릭 정의 (이 문서 §3~10 내용을 축약)
2. 기본 임계값과 근거 (spec.md §6.2 참조)
3. 튜닝 시 관찰해야 할 신호
4. MVP 제한 사항 (character-monopoly skip 조건 등)

---

## 검증 체크리스트

- [ ] `npx tsc --noEmit` 에러 0
- [ ] `node --test lib/graph/metrics.test.mjs` 전체 통과
- [ ] README.md 존재, 각 메트릭이 한 섹션씩 기술
- [ ] 함수 시그니처가 이 스펙과 정확히 일치
- [ ] v1 파일 건드리지 않음

---

## scout 위임 프롬프트 템플릿

```
참조: .agent/plans/IMPLEMENTATION.md, .agent/plans/w3-metrics.md, spec.md §6, lib/types-v2.ts

작업: W3 결정론 메트릭 엔진 구현.
- analyzeGraph 순수 함수 + 유닛 테스트
- character-monopoly 는 ownedBy 부재로 skeleton 만. 주석으로 명시
- unlock 관련 처리는 기본 그래프 / unlock 그래프 분리해서 각각 계산
- 성능 걱정 불필요 — 카드 ≤ 32, atom ≤ 20

완료 시 변경 파일 + 테스트 실행 출력 + 알려진 제약 보고.
```

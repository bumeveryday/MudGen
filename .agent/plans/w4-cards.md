# W4 — Cards 생성 API + Step 3 UI

**선행**: W2 (Graph 확정), W3 (메트릭 엔진)
**담당**: scout 위임. 프롬프트는 Claude 마감
**참조**: `spec.md` §3.3, §4, §6, §8 (Step 3), `DESIGN_DISCUSSION.md` §16.6

---

## 목적

확정된 Graph 를 입력으로 카드 전량 + 링크·basis 를 LLM 이 생성. 작가가 편집·결정론 메트릭 확인·second-read 체크박스로 카드 지정. 감사관 호출은 W5.

---

## 산출물

### 신규 파일

- `lib/prompts/v2/cardsGen.ts` — Cards 생성 프롬프트
- `app/api/v2/cards/generate/route.ts` — SSE 스트리밍
- `components/v2/CardsPanel.tsx` — Step 3 전체 레이아웃
- `components/v2/CardRow.tsx` — 카드 한 장 편집 (접힘/펼침)
- `components/v2/LinkEditor.tsx` — 한 카드의 `links[]` 행 단위 편집
- `components/v2/MetricsSidebar.tsx` — 우측 결정론 메트릭 표시
- `components/v2/SecondReadCheckbox.tsx` — 카드 하나에 second-read 지정 UI

### `app/api/v2/projects/[id]/route.ts` 확장

- PATCH `op: 'push-cards'` 추가
- PATCH `op: 'update-card'` 추가 (카드 하나만 갱신 — 새 버전 push 없이 현재 active cards 를 mutate. **단, 이러면 hash 가 변한다 — cards 엔티티를 통째로 새 hash 로 다시 push 해야 한다**. 즉 `update-card` 는 내부적으로 `pushCards` 와 같은 효과. 단, 변경이 사소할 때 history 를 너무 빨리 소비하는 문제가 있음)

> **설계 결정**: 카드 편집마다 새 버전 push 는 과함. `update-card` 는 active cards 엔티티의 `cards[i]` 를 제자리 수정하고 hash 재계산·activeCardsId 의 파일만 갱신. history 는 건드리지 않음. 단 characters 는 이 변경으로 stale 이 될 수 있음. 문서화 필수.

스토어 함수 추가 (`lib/projectStore.ts` 를 W4 에서 소폭 확장):

```ts
export function mutateActiveCards(
  id: string,
  mutator: (cards: Cards) => Cards,
): ScenarioProject | null
```

내부 동작: active cards 를 mutator 로 새 객체로 만들고, hash 재계산 후 in-place 저장 (history push 없음).

---

## 데이터 계약

### `POST /api/v2/cards/generate`

- body: `{ projectId: string }`
- 서버: projectId 로 프로젝트·active graph 로드 → 프롬프트 → OpenRouter 스트리밍
- 응답: SSE. delta `{ type: 'delta', text }`, 완료 `{ type: 'done', cards: CardsDraft }`
- CardsDraft: `Omit<Cards, 'id'|'hash'|'createdAt'|'graphHash'>` — 즉 `{ cards: Card[] }`. 단 `Card.id` 는 tempId 로 받아 클라이언트에서 `id: genId('card')` 로 교체
- 클라이언트는 수신 후 `PATCH .../projects/[id]` `op: 'push-cards'` 로 저장

### `PATCH` 확장

```ts
type PatchOp =
  | ... 기존
  | { op: 'push-cards'; data: Omit<Cards, 'id'|'hash'|'createdAt'|'graphHash'> }
  | { op: 'update-card'; cardId: string; patch: Partial<Card> }
  | { op: 'toggle-second-read'; cardId: string; atomId: string; enabled: boolean }
```

`toggle-second-read` 는 해당 card 의 `links` 에서 `atomId` 링크 찾아 `unlockedBy` 를 추가/제거. 링크가 없으면 새 link 생성 (role `corroborating`, weight 0.5, basis 빈값, unlockedBy 지정). 작가가 basis 는 나중에 채운다는 전제.

---

## 프롬프트 설계 (`cardsGen.ts`)

### 시스템 프롬프트

1. 역할: 머더 미스터리 단서 카드 디자이너. Graph (atoms + murderer + victim + synopsis) 를 입력으로 카드 전량 설계.
2. 수량 규칙 (spec §6.1 유지):
   - 4인 24장 / 5인 28장 / 6인 32장
3. 카드별 규칙:
   - `surface`: 플레이어가 읽는 본문. 주어 익명화 권장 ("A 가 10시에 차고를 열었다" → "차고 문이 10시에 열렸다"). 직접적 범인 지목 금지
   - `title`: 탐색 카드일 때 장소에 노출. 탐색 카드 제목은 **모호**, 맥거핀 카드 제목은 **중요해 보여야**
   - `location`: 장소 분산
   - `tags`: 분류 키워드 2~4개
   - `tier`: 1 (시작 공개), 2 (조사로 획득), 3 (교환 필수) — 기본 분포 대략 2:3:1
   - `isPublic`: true 면 전체공개 (장소에 내용 노출). 전체공개 카드만으로도 범인 특정 가능해야 함
   - `links[]`: 이 카드가 가리키는 atom 들. 각 link 는 `{ atomId, role, weight, basis, unlockedBy? }`
     - `role`: direct (단독 증명), corroborating (합성 필요), misdirection (가짜 방향)
     - `basis`: 작가가 편집할 수 있는 "왜 이 카드가 이 atom 을 가리키는지"의 자연어 근거. 1~2 문장
     - `unlockedBy`: **(second-read)** 이 atom 이 공개된 후에야 이 링크가 활성화됨
   - `notesForGM`: basis 와 별도, GM 이 운영할 때 필요한 맥락 (예: "이 카드를 ○○가 먼저 보면 ○○의 의심을 증폭")
4. **second-read 요구**: **각 플레이어 캐릭터의 비밀 atom 1개씩** 을 second-read 로 풀리게 설계. 즉 최소 `playerCount - 1` 장 (범인 제외) 의 카드가 `unlockedBy` 를 가짐.
5. **그래프 제약**:
   - 모든 atom 은 ≥ 2 장의 카드에 걸림 (misdirection 제외하고)
   - direct 단독 해결 atom 비율 낮출 것
   - 맥거핀 카드 (`misdirection` link 가진 카드) 전체의 10~20%
6. **출력 형식**: JSON 배열 `{ "cards": [ ... ] }`. 카드 id 는 `tempId` (숫자 문자열 "1".."32"). 설명 문장 금지.

### 유저 프롬프트

```
[Graph 요약]
범인: {graph.murderer}
피해자: {graph.victim.name} ({graph.victim.job})
등장인물: {graph.playerNames.join(', ')}
시놉시스: {graph.synopsis}

[Atoms]
{graph.atoms.map(a => `- [${a.kind}${a.owner ? `/${a.owner}` : ''}] ${a.slotLabel}: ${a.fact}`).join('\n')}

[NPC]
{graph.npcs.map(n => `- ${n.name} (${n.role}): ${n.knowledge}`).join('\n')}

위 Graph 에 대해 {cardCount}장의 카드 JSON 을 생성하라. second-read 카드는 (범인 제외) 플레이어 비밀마다 1장씩 필수.
```

---

## UI 세부 — Step 3 (`CardsPanel`)

### 레이아웃

```
┌──────────────────────────────────┬──────────────────┐
│ [검색] [필터: tier·tag·relevantChar]│ MetricsSidebar   │
│                                  │  ─ Hard: 2       │
│ [CardRow #1]                     │  ─ Warning: 4    │
│ [CardRow #2]                     │  ─ Summary       │
│ ...                              │                  │
│                                  │ (감사 리포트      │
│ [+ 카드 추가] [전체 재생성]          │  는 W5 에서 추가) │
└──────────────────────────────────┴──────────────────┘
```

### `CardRow`

- 접힘 상태: `#N · {title} · {location} · tier:{tier} · {isPublic? '공개' : '탐색'} · links:{n}`
- 펼치면:
  - surface textarea
  - title / location / tags / tier / isPublic / relevantChar 인라인 편집
  - `LinkEditor` — 이 카드의 링크 리스트
  - notesForGM textarea
  - 하단: `[이 카드 삭제] [이 카드 재생성 (v2)]`

### `LinkEditor`

```
[atom 드롭다운] [role select] [weight slider] [basis textarea] [unlockedBy 드롭다운 (선택)] [삭제]
[+ 링크 추가]
```

- atom 드롭다운: graph.atoms 목록에서 선택. 표시: `${slotLabel} (${kind}${owner})`
- role 색상: direct 파랑 / corroborating 회색 / misdirection 빨강
- unlockedBy 드롭다운 상단에 "second-read 로 지정" 체크박스. 체크 시 드롭다운 활성

### `SecondReadCheckbox`

`CardRow` 헤더 옆 배지형 체크박스 — 이 카드의 **주 링크** (direct 역할 링크) 에 대해 빠르게 second-read 토글. 상세 제어는 `LinkEditor` 에서. 요구사항: 카드 헤더에서 한 번에 "이 카드를 second-read 로!" 지정 가능해야 함 (작가 UX).

### `MetricsSidebar`

- `analyzeGraph({ atoms: activeGraph.atoms, cards: activeCards.cards, playerCount: hook.playerCount })` 를 `useMemo` 로
- hard 위반은 빨간 배지, warning 은 노란 배지
- 각 위반을 클릭하면 해당 targetId 카드·atom 으로 스크롤·하이라이트

### 상단 액션 바

- `[Graph 보기]` (접힌 상단 패널 열기)
- `[전체 재생성]` — 확인 다이얼로그 + `POST .../cards/generate` 재호출 → 기존 active cards 는 history 로 이동 (스토어의 history 5 상한 동작)
- `[다음 단계 (Characters)]` — hard 위반 있으면 경고하되 진행은 허용

---

## 검증 체크리스트

- [ ] `npx tsc --noEmit` 에러 0
- [ ] `/v2` Step 3 진입 → 자동으로 Cards 스트리밍 or 수동 "생성" 버튼
- [ ] 생성된 cards 파일 저장 (`data/projects-v2/*.json` 내 `cardsHistory[0]`)
- [ ] 개별 링크 편집 → `mutateActiveCards` 로 즉시 반영, hash 변경 확인
- [ ] second-read 체크박스 → `toggle-second-read` 동작
- [ ] MetricsSidebar 에 메트릭 실시간 반영
- [ ] 카드 수가 playerCount 에 맞음 (4→24, 5→28, 6→32)
- [ ] 범인 제외 각 플레이어마다 second-read 카드 ≥ 1 장 생성되는지 (generator 출력 검증)
- [ ] v1 파일 건드리지 않음

---

## 알려진 리스크

1. **프롬프트 복잡도**: 수량·링크·second-read·misdirection 규칙이 많아 LLM 이 일부 규칙을 놓칠 가능성. 생성 후 MetricsSidebar 에서 즉시 가시화되므로 작가가 재생성으로 대응. W5 감사관이 추가 안전망.
2. **토큰 한도**: 32장 카드 + 링크 모두 JSON 으로 single-shot 이면 12k 토큰 권장. 실제 토큰 소비 측정 필요. 초과 시 2회 분할 생성 로직 추가는 v2.
3. **tempId → id 치환**: 클라이언트에서 card + link 내부 atomId 매핑 주의. link.atomId 는 `graph.atoms[].id` 로 매칭되는 **기존 id** 여야 함. LLM 에는 기존 atom id 를 전달할 것.

---

## scout 위임 프롬프트 템플릿

```
참조: .agent/plans/IMPLEMENTATION.md, .agent/plans/w4-cards.md, spec.md §3.3·4·6·8, lib/types-v2.ts, lib/projectStore.ts, lib/graph/metrics.ts (W3 산출물)

작업: W4 전체.
- 프롬프트는 초안만. Claude 가 마감
- mutateActiveCards 스토어 함수 추가
- 리스크 3 (tempId 매핑) 에 주의. atom id 는 기존 id 그대로 사용
- 완료 시 체크리스트 전부 + 실제 생성 1회 테스트 로그
```

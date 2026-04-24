# W8 — Stale 배지 + 버전 이력 UI

**선행**: W6 완료
**담당**: scout 위임
**참조**: `spec.md` §7, §8.1, §8.2, `lib/projectStore.ts` 의 `computeStale`, `setActive`

---

## 목적

프로베넌스 해시로 계산된 stale 상태를 UI 에 가시화하고, 각 층의 버전 이력 (최대 5개) 을 드롭다운으로 노출. 과거 버전 선택 시 active 포인터를 되돌리고 하위 층 stale 표시.

---

## 산출물

### 신규 파일

- `components/v2/StaleBadge.tsx` — 한 층의 stale 여부 배지
- `components/v2/VersionDropdown.tsx` — 한 층의 버전 이력 드롭다운
- `components/v2/StepHeader.tsx` — 각 Step 페이지 공통 헤더 (스텝 이름 + StaleBadge + VersionDropdown + 재생성 버튼)

### 수정 파일

- `components/v2/GraphDraftPanel.tsx` (W2)
- `components/v2/CardsPanel.tsx` (W4)
- `components/v2/CharactersPanel.tsx` (W6)

각 panel 상단에 `StepHeader` 삽입.

### `app/api/v2/projects/[id]/route.ts` 확장

- PATCH op: `{ op: 'set-active'; layer; versionId }` 이미 W2 에서 준비. 여기서 UI 에 연결.
- 새 엔드포인트: `GET /api/v2/projects/[id]/stale` — `computeStale(project)` 결과 반환. 또는 기존 `GET /[id]` 응답에 `stale: StaleFlags` 필드를 포함시켜 추가 호출 없이 사용. **후자 권장**.

`readProject` 래핑 엔드포인트가 `{ project, stale }` 을 반환하도록 수정.

---

## 데이터 계약

### `GET /api/v2/projects/[id]` 응답

```ts
{
  project: ScenarioProject,
  stale: StaleFlags   // { graph, cards, characters }
}
```

### PATCH `set-active`

- body: `{ op: 'set-active', layer: 'graph'|'cards'|'characters', versionId: string }`
- 서버: `setActive(id, layer, versionId)` → 갱신된 project 반환
- 클라이언트: 응답으로 상태 교체 + stale 재계산

---

## UI 세부

### `StaleBadge`

```tsx
// props: stale: boolean, reason?: string
// 렌더: stale === false 면 null, true 면 "⚠ stale" 배지
```

- 노란 배경 + 경고 아이콘
- 툴팁: "상위 층이 수정되었습니다. 재생성을 권장합니다. (이유: {reason})"

### `VersionDropdown`

```
[버전 3 / 5 ▼]
 ─ 버전 3 (활성) · 2026-04-23 14:20
 ─ 버전 2 · 2026-04-23 13:55
 ─ 버전 1 · 2026-04-23 13:40
```

- 활성 버전 체크 표시
- 클릭 시 `PATCH op:'set-active'` 호출 → 확인 다이얼로그 ("하위 층이 stale 됩니다. 계속?")
- history 가 1개 이하면 드롭다운 비활성

### `StepHeader`

```tsx
interface StepHeaderProps {
  stepName: string              // 'Graph' / 'Cards' / 'Characters'
  project: ScenarioProject
  stale: StaleFlags
  layer: 'graph' | 'cards' | 'characters'
  onRegenerate?: () => void
}
```

레이아웃:

```
[Graph]  [⚠ stale] [버전 3/5 ▼]                [전체 재생성]
```

### 전역 stale 요약 (선택)

Step indicator 위치에 각 스텝 아이콘에 작은 stale 점. 이미 Step 네비게이션이 있으면 거기에 병합.

---

## 이력 복원 흐름

1. 사용자가 VersionDropdown 에서 과거 버전 선택
2. 확인 다이얼로그 ("이 버전으로 돌리면 하위 층 모두 stale 됩니다. 계속?")
3. `PATCH op:'set-active'` 호출
4. 응답으로 project·stale 갱신
5. 현재 Step 이 해당 층이면 active 데이터 교체 (화면 내용 교체)
6. 하위 Step 탭에 stale 배지 즉시 표시

---

## 검증 체크리스트

- [ ] `npx tsc --noEmit` 에러 0
- [ ] `GET /api/v2/projects/[id]` 응답에 `stale` 포함
- [ ] Hook 수정 → Graph 층 stale 배지 즉시 노출
- [ ] Graph 재생성 후 Cards·Characters 층에 stale 배지
- [ ] VersionDropdown 에서 과거 버전 선택 → active 포인터 갱신·화면 교체
- [ ] 이력 5개 초과 시 가장 오래된 것 drop (스토어 `trimHistory` 동작 확인)
- [ ] 하위 층 stale 상태에서 현재 층을 재생성하면 하위 stale 유지·재계산
- [ ] v1 파일 건드리지 않음

---

## 알려진 리스크

1. **active 가리키는 버전이 drop 되는 상황**: `trimHistory` 는 active 보호 로직이 있지만, 매우 오래된 active 버전이 있으면 N > 5 상태 지속됨. UI 에 "이력 제한 초과" 경고 배지 정도만 띄우고 수동 정리는 v2
2. **set-active 로 과거 버전 복원 후 재생성 시 history 쌓임**: 현재 active 가 중간 버전인데 새 push 하면 history = [..., 중간, 신규]. 오래된 것부터 drop 되므로 "분기" 효과가 없음 — MVP 선형이므로 의도대로
3. **stale 계산 비용**: 매 요청마다 `computeStale` 호출. `computeStale` 는 O(N) 검색이지만 N ≤ 5 라 문제 없음

---

## scout 위임 프롬프트 템플릿

```
참조: .agent/plans/IMPLEMENTATION.md, .agent/plans/w8-stale-version.md, spec.md §7·8, lib/projectStore.ts (computeStale, setActive)

작업: W8 전체.
- StepHeader 를 Graph/Cards/Characters panel 에 모두 연결
- GET 응답에 stale 포함시키는 라우트 수정
- 확인 다이얼로그 UX 신경 쓸 것 — 과거 버전 복원은 파괴적 느낌 덜도록
```

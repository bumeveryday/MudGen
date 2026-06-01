# Graph 5분할 + 멀티패널 작업장 + Gemma 정합 감시

작성: 2026-04-26
상태: 설계 — 구현 다음 세션
연관: `lib/types.ts` (Graph), `app/page.tsx` (graph step), `components/v2/GraphReview.tsx`

---

## 0. 동기

현재 `graph` 단계가 너무 뚱뚱함. 한 번 LLM 호출로 캐스팅 + 사건 골자 + 동기 아크 + 과거 사건 + atom 15~24개 + arc-pastEvent 결합까지 다 만든 뒤 작가가 한 번에 검수. 결과:
- LLM 응답 무거움, 재생성 한 번 = 모든 작가 편집이 priorDraft 가드에 의존
- 검수 부담 한 번에 몰림 — 한 부분 고치려면 전체 화면을 스크롤
- 단계 간 상호작용(캐스팅↔아크↔과거)을 한눈에 못 봄

해결:
1. graph 를 **5개 서브 단계** 로 분할
2. 5개를 동시에 띄울 수 있는 **메인+사이드4 레이아웃**
3. 단계 간 정합을 **로컬 Gemma** 가 백그라운드에서 분석·피드백

---

## 1. 5분할 서브 단계

| # | 이름 | 산출물 (Graph 의 일부) | 의존 |
|---|------|-----------------------|------|
| G1 | 캐스팅 | `playerNames`, `victim`, `npcs`, `murderer` | (Hook) |
| G2 | 사건 골자 | `synopsis`, `containment`, 표층 truth atom (사망 시각/장소/방법 등 5~6개) | G1 |
| G3 | 동기 아크 | `murdererArc` (6단계 내면 변형) | G1, G2 |
| G4 | 과거 사건 | `pastEvents` (2~3개 + `partialWitnesses` 분배) + `arcStage` 결합 | G3 |
| G5 | Atom 보강 | 캐릭터별 secret atom + 비밀/트릭 atom + balance 검증 + arc.atomIds 매핑 | G1~G4 |

작가 통합 메모 (`trickSketch` / `keyRelations`) 는 어느 패널에서나 편집 가능 — 단계 외부의 *전 패널 공유* 영역으로 둠 (현재 G 전체에 사이드바로).

### 1.1 LLM 프롬프트 분할

각 서브 단계별 프롬프트를 신규 작성:
- `lib/prompts/graphCasting.ts` — G1
- `lib/prompts/graphSynopsis.ts` — G2 (G1 결과 입력)
- `lib/prompts/graphArc.ts` — G3 (G1, G2 입력)
- `lib/prompts/graphPastEvents.ts` — G4 (G1, G3 입력)
- `lib/prompts/graphAtoms.ts` — G5 (G1~G4 전부 입력)

각 프롬프트는 `priorDraft` 가드 패턴 동일 적용.

### 1.2 API 라우트 분할

```
/api/graph/casting
/api/graph/synopsis
/api/graph/arc
/api/graph/pastEvents
/api/graph/atoms
```

각각 stream + preview 쌍. 기존 `/api/graph/draft` 는 *deprecated* 표시 후 제거.

---

## 2. 레이아웃 — 메인 + 사이드 4

### 2.1 구조

```
┌─────────────────────────────────────────────────────────────┐
│  Header — 프로젝트명, 저장, 라이브러리                       │
├──────┬──────────────────────────────────────────┬───────────┤
│ G1   │                                          │ G3        │
│ 캐스팅│              MAIN (active)               │ 동기 아크 │
│ 요약 │             확장된 편집 영역             │ 요약      │
├──────┤                                          ├───────────┤
│ G2   │                                          │ G4        │
│ 골자 │                                          │ 과거 사건 │
│ 요약 │                                          │ 요약      │
└──────┴──────────────────────────────────────────┴───────────┘
                  ↑ 하단에 G5 (atom 보강) 가로 띠 (요약/스크롤)
```

- **메인**: 작가가 현재 편집 중인 1개 패널. 풀 편집 UI.
- **사이드 4**: 나머지 4개 패널의 컴팩트 read-only 요약 (1줄~3줄 헤드라인 + 핵심 필드 미리보기).
- **사이드 패널 클릭 → 메인 전환**: 클릭한 패널이 메인으로, 직전 메인은 사이드로 swap.
- **G5 (atom 보강)** 은 양이 많아 하단 가로 띠에 별도 (또는 메인 전환 시 풀 화면).

### 2.2 좁은 화면 fallback

- `< 1280px`: 사이드 패널 숨김, 상단에 5개 탭 (현재 step 탭 유사).
- `1280px ~ 1600px`: 좌측 사이드만 표시 (G1, G2), 우측 G3/G4 는 collapsed strip.
- `>= 1600px`: 풀 5패널.

### 2.3 컴포넌트 구조

```
components/v2/graph/
  GraphWorkbench.tsx         # 5패널 컨테이너, 메인 패널 ID 상태
  GraphPanel.tsx             # 단일 패널 (편집/요약 모드 토글)
  panels/
    CastingPanel.tsx         # G1 편집 UI
    SynopsisPanel.tsx        # G2
    ArcPanel.tsx             # G3
    PastEventsPanel.tsx      # G4
    AtomsPanel.tsx           # G5
  panels/summary/
    CastingSummary.tsx       # G1 요약 (사이드용)
    ...
```

기존 `GraphReview.tsx` 는 호환 모드(?) 또는 *deprecated*. v1→v2 마이그레이션 같은 기존 데이터(통합 graph) 를 5패널로 뿌리는 어댑터 필요.

---

## 3. 의존 그래프 + Stale 정책

### 3.1 의존 그래프

```
G1 (캐스팅)
 ├─ G2 (골자)
 ├─ G3 (아크)        ← G1, G2
 │   └─ G4 (과거)    ← G1, G3
 │       └─ G5 (atom) ← G1, G2, G3, G4
 └─ ...
```

### 3.2 Stale 판정

각 패널마다 `inputHash` (자기 의존하는 상위 패널들의 hash 합) 저장. 상위 패널 변경 시 `inputHash` 어긋남 → stale 배지.

```ts
interface SubGraphState {
  G1: { data: Casting; hash: string }
  G2: { data: Synopsis; hash: string; inputHash: string }  // G1 의 hash
  G3: { data: Arc; hash: string; inputHash: string }       // G1+G2
  G4: { data: PastEvents; hash: string; inputHash: string } // G1+G3
  G5: { data: Atoms; hash: string; inputHash: string }     // G1+G2+G3+G4
}
```

stale 배지는 "데이터는 있지만 의존 변경" 표시 — 작가가 무시·재생성 결정.

### 3.3 통합 → Graph 객체

5개 패널의 데이터를 하나의 `Graph` 객체로 합치는 `assembleGraph(state)` 함수. confirmGraph 시 호출되어 `pushGraph` 입력으로 들어감.

---

## 4. Gemma 정합 감시

### 4.1 동작

- 모든 패널 텍스트 변경에 대해 디바운스 1500ms.
- 디바운스 만료 시 백그라운드 fetch → `/api/graph/coherence`
- API 라우트는 ollama gemma4:e4b 호출 (이미 `/api/chat` 등에서 사용 중)
- 응답: 변경 패널 ID + 영향받는 다른 패널 ID 별 1~3줄 영향 분석

### 4.2 프롬프트

```
너는 머더 미스터리 *정합 감시자* 다. 작가가 [G3 동기 아크] 를 수정했다.
아래 5개 패널을 읽고, G3 변경이 다른 패널 (G1, G2, G4, G5) 에 미치는 영향을 짚어라.

규칙:
- 좋은 변경은 짧게 OK. 정합 깨짐만 자세히.
- 패널 별 1~3줄. 어긋난 부분 *어떻게 어긋났는지* 구체.
- 의견·평가 금지. 사실만.

출력 JSON:
{
  "G1": "OK" | "박지호 → 박지수 이름 바뀜, 캐스팅에는 박지호 그대로",
  "G2": "OK" | "...",
  "G4": "OK" | "...",
  "G5": "OK" | "..."
}

[G1 캐스팅]
{{cast JSON}}

[G2 골자]
{{synopsis JSON}}

...

[G3 변경 후]
{{arc JSON}}

[G3 변경 전 (어떻게 바뀌었는지)]
{{arc JSON before}}
```

### 4.3 UI

- 각 사이드 패널에 작은 배지: `⚠ 정합` (gemma 가 OK 아닌 메시지를 줬을 때)
- 클릭 → 1~3줄 영향 분석 popover
- 메인 패널 하단에 "이 변경의 영향" 라이브 영역 (선택)
- 작가가 메시지 dismiss 가능 — dismiss 한 메시지는 같은 변경에서 다시 안 뜸

### 4.4 비용/지연

- gemma4:e4b 로컬, 호출당 2~5초 (5패널 + 직전 diff 약 4k 토큰)
- 디바운스 1500ms + 호출 3초 = 작가 멈춘 후 4.5초 후 배지 등장
- 결과 캐싱: 같은 (변경 패널 hash, 다른 패널 hash) 조합은 캐시 키로 저장 (1회만 호출)

### 4.5 위험 + 가드

- **false positive**: gemma 가 잘못 짚을 수 있음. 사용자 신뢰 잃지 않도록 *작가 권한* 명확히 — 모든 메시지는 "참고" 라벨.
- **너무 잦은 호출**: 디바운스 1500ms + concurrent 1개 (요청 중에 새 요청 오면 직전 abort).
- **gemma 미설치 환경**: API 라우트가 ollama 미작동 시 fail-silent. 배지 안 뜸.

---

## 5. 마이그레이션 계획 (구 graph → 5패널)

기존 프로젝트의 `Graph` 객체를 5개 서브 패널로 분해하는 어댑터. `lib/projectStore.ts` 에 마이그레이션 함수 추가:

```ts
function splitLegacyGraph(g: Graph): SubGraphState {
  return {
    G1: { data: { playerNames, victim, npcs, murderer }, hash: ... },
    G2: { data: { synopsis, containment, surfaceAtoms: g.atoms.filter(a => a.layer === '표층' && a.kind === 'truth') }, ... },
    G3: { data: { murdererArc: g.murdererArc }, ... },
    G4: { data: { pastEvents: g.pastEvents }, ... },
    G5: { data: { secretAtoms: g.atoms.filter(...), 비밀트릭Atoms: g.atoms.filter(...) }, ... },
  }
}
```

기존 `graphHistory` 는 그대로 두고, 활성 graph 만 분해해서 5패널 작업장에 띄움.

---

## 6. 구현 순서 (다음 세션)

1. **타입 + 분해 어댑터** — `SubGraphState` 인터페이스, `splitLegacyGraph` / `assembleGraph` 구현. 기존 데이터 손상 없는지 round-trip 테스트.
2. **5개 LLM 프롬프트 + API 라우트** — 각 단계별 독립 호출 가능 + priorDraft 가드 + 상위 의존 주입.
3. **레이아웃 컴포넌트** — `GraphWorkbench` + 5개 panel/summary 쌍. 일단 정적 그리드, swap 로직.
4. **Stale 판정 + 배지** — `inputHash` 추적, 사이드 패널 stale 표시.
5. **Gemma 정합 감시** — `/api/graph/coherence` API, 디바운스 fetch, popover UI.
6. **마이그레이션 + 작가 흐름 테스트** — 기존 프로젝트 열어 5패널이 정상 채워지는지, 한 패널 수정→다른 패널 stale/Gemma 메시지 정상 동작 확인.

---

## 7. 미결 / 다음 회의 거리

- G5 (atom 보강) 의 자리 — 메인+사이드 4 에서 어디 둘지: 하단 가로 띠 vs 사이드 5번째? 그리드 6칸으로? 작가 프로토타입 후 결정.
- 레이아웃 라이브러리: 일단 CSS Grid 만으로. resize 가 필요해지면 react-resizable-panels 검토.
- gemma 응답이 1~3줄을 넘기는 경우 잘라낼지 / 펼침 토글 둘지.
- gemma 호출 중 작가가 다음 변경 — 직전 호출 abort 하고 새 호출 vs 큐.
- Cards 단계도 tier 별 3분할 검토 (graph 5분할 정착 후).

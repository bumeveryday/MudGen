# 그래프 모델 재설계 — 설계 기록 (2026-06-04)

> **상태: 증분1 구현됨(`feat/inference-edges`, 커밋 `e0944e5`), 나머지 설계 단계.** 이 문서는 2026-06-04 세션의 논의를 *환각 없이* 보존하기 위한 것.
> **증분1 한계·피드백 = `inference_limitations.md`(결함/범위/영구 3분류).**
> 각 항목에 **[사실]**(현재 코드에서 확인) / **[설계]**(합의했으나 미구현) / **[판단콜]**(미확정) / **[미결]** 표시.
> 구현 시점에 [설계]는 실소스와 대조할 것. 철학층 변경 아님 — `SHARED_PHILOSOPHY.md` 불변.

---

## 0. 한 줄 요약

생성기는 *사실 더미*를 잘 만들지만 *그래프*를 못 만든다. 결핍은 atom 수가 아니라 **atom 사이의 엣지(추론 의존성)**. 핵심 작업 = "엮는 기능"이고, 그 어려운 부분은 긋는 UI가 아니라 **정직성을 지키는 검증기 = 평가층**이다. 평가층의 목적 = **테스트 플레이에서야 터질 문제를 사전에 시각화**(테플 최소화).

---

## 1. 진단 — 현재 코드 사실

- **[사실]** "Graph" 객체는 그래프가 아니라 *사실 인벤토리*. 저장된 v2 산출(`data/projects-v2/`)은 평평한 atom 14~15 + 동기 arc 6단계 + pastEvents 2개. **atom 사이 엣지 0.**
- **[사실]** 존재하는 cross-link은 전부 내러티브-시간: `MurdererArcStep.atomIds`(`types.ts`), `PastEvent.arcStage`. = 왜/언제. 추론-시간(무엇을 합쳐 무엇이 강제되나)은 없음.
- **[사실]** 추론 구조가 cards 층(`CardLink.unlockedBy`, `types.ts`)으로 미뤄졌는데 v2 저장 프로젝트 **전부 `cards:0`** — 거기까지 도달 못 함.
- **[사실]** `lib/prompts/graph.ts:60` 이 atom→atom 구조를 *명시적으로 금지*: "각 atom 은 독립. … 카드가 고리를 만드는 것이지 atom 자체가 아님."
- **[사실]** `lib/graph/metrics.ts:40 checkAtomPathBelow2` 는 *모든 atom이 양성 load-bearing*이라 가정(균일하게 "기본 링크 카드 ≥2").
- **[사실]** `PartialWitness.asMisreading`(`types.ts`) = 플래그만 있고 구조적 효과 0. `normalizeGraphDraft`(`app/page.tsx:121`)가 boolean으로만 보존.
- **[사실]** 하류(`lib/prompts/cards.ts`·`character.ts`·`auditors.ts` + `app/page.tsx` normalize)가 `graph.atoms`/atom 필드를 21곳에서 소비 → **flat-atom 모양이 하류 전체에 결합.**
- **[해석]** 과생산해도 부족한 이유 = 결핍이 엣지-부재라서. 과생산 atom = 노이즈가 아니라 *후보 팔레트*.

---

## 2. 설계한 모델 (스펙 — 미구현)

### 2.1 생산 경로 & 정직성 경계
- **[설계]** atom은 LLM이 평평 생성(이미 잘함) → **추론 엣지는 작가가 수작업 + LLM이 제안→작가 승인**. 수동 도구가 기반, LLM 제안은 가속기.
- **[설계]** 정직성 경계: 작가가 *의미*(AND/OR 게이트·엣지) 선언, 도구는 *구조*만 검사하고 *결과*를 가시화. "A∧B가 D를 함의하나"는 안 따짐(=자동화 천장, 직면하되 푸는 척 안 함).
- **[설계]** 엮기 = 평가. 엣지를 그으면 도구가 즉시 도달성/컷/기억부담을 표시. 두 기능은 같은 코드·화면.

### 2.2 노드 모델 (typed 그래프)
- **[설계]** 타입: **C**(캐릭터) / **E**(사건) / **S**(상태) / **D**(파생결론).
- **[설계]** 분리 불가능 튜플 원리("행동⊥시간"): E=(주체,행동,시간,장소), S=(주체들,술어).
  - **E**: `actor`(`unknown` 허용=평결 빈칸), `action`, `seq`, `place`, `knownBy`, `traces`, `concurrentWith?`.
  - **S**: `subjects`(1~2), `predicate`, `validity?`, `knownBy`, `expectation?`(미래/조건 상태).
  - **D**: `proposition`, `inputs[]`, `gate:'and'|'or'`, `basis`(작가 소유).
- **[설계]** E/S 분류 규칙: 시각 박힌 *발생*=E / 지속 *조건*=S(미래·조건부 포함, 욕망 점화 직전 seq에 위치). 동기=상태축(S), 행위=사건축(E).

### 2.3 시간 = 계층 `[역사, 씬, 행동]` (layer 흡수)
- **[설계]** level1=역사(에포크) **= 옛 `layer` 필드 대체**. 배경 클러스터 1~3개(coarse). level2=씬, level3=최소행동.
- **[설계]** 튜플 `[int,int,int]`(사전식 정렬·무오버플로) 권장 / packed 5자리 int 대안. era별 seq 라인 분리 = 충돌 감소. cross-era 연결 = trace. 동시성=동일 튜플/`concurrentWith`.

### 2.4 슬롯 = verdict 수렴점
- **[설계]** 살인 E 위 who/how/why/when **슬롯**. 미정 슬롯 = `{unknown, confirmedBy[], gate}`(자기 확증 증거 가리킴, 직접사실+추론-단서 혼합). verdict = 슬롯 다 resolved된 살인 E. 떠도는 D 아님 — D는 슬롯 confirmedBy의 input.

### 2.5 observer 차원 (depth)
- **[설계]** 속성은 절대값 vs 인덱싱값(observer/era). `knownBy`(= **캐릭터 시트가 depth-0의 SoT**)가 씨앗.
- **[설계]** `depth(node, observer)` = observer의 depth-0서 추론 거리. **AND: 1+max / OR: 1+min**.
- **[설계]** 카드층 = transport(게임 중 depth 낮춤), 닻 아님. 시트가 닻.
- **[설계]** 통합: 범인 위치(verdict가 depth-0) · 적대적 min-cut(남의 verdict-depth 최대화) · 두 렌즈(design-time collective ↔ post-hoc per-player, *같은 함수 다른 observer*) · 교환 필수(남의 depth-0 수입).
- **[설계]** **per-seat 그래프 뷰** = design-time 1급 도구(테플 사전시각화). design-time 기본 프레임 = 비-범인(개별 per-player + collective−범인); 범인 프레임은 degenerate(진단용). MM은 혼자 못 풂 → per-player "단독 도달성"은 판정용이 아니라 좌석별 시야·기여·맹점 보기용.

### 2.6 유지(retention) — 시각화, 게이트 아님
- **[설계]** 플레이어는 전 컨텍스트 못 듦 → 청킹으로 깊은 결론(depth≥3)만 보유(전제 망각).
- **[설계]** 메트릭 = ~~페블링 절대수~~ → **fan-out-spread**: 한 사실이 멀리 떨어진 depth의 여러 소비자에 부채질 → 오래 보유/재취득 = 부담. (`max(소비자 depth) − availability depth`)
- **[설계]** D 노드 = 인지 비계(청크 포인트). 밀도 과잉("정보량 너무 많아") 해법 = 사실 줄이기 아니라 청크 포인트로 span 끊기. **표시만, pass/fail 게이트 ❌**(메트릭 맹종 금지, `SHARED_PHILOSOPHY` 정렬).

### 2.7 평가층 — 정적 플래그 (비예측)
- **[설계]** 도구는 "이 판이 풀릴 것이다"를 예측 안 함. "풀릴 *수 있는* 구조인가"만:
  - 도달성(hard): 자유공유 가정 시 verdict 경로 존재?
  - 적대적 컷(warning): 범인 단독 비협조로 끊기나(min-cut)?
  - retention(warning): fan-out-spread 고-span?
  - 오독 활성/철회가능/진단(아래).
- **[설계]** 카드층은 도달성 *존재성*에만 입력. 드로우 순서·발견운·공유의지 시뮬 ❌.

### 2.8 오독 / 믿음 메커니즘
- **[설계]** `Misread{observer, trigger, believesAs(falsehood노드)}`. trigger 도달 시 거짓 전제 주입 → **기존 엣지를 타고** 거짓 결론으로 전파.
- **[설계]** 철회: (1) 슬롯-resolved가 경쟁 거짓값 *자동 모순*(캐스케이드, 기계 0 — 오귀속형 무료) / (2) 명시 `Contradicts`(날조형만).
- **[설계]** `blocks[]`(믿음-시야 가림) = 북극성 "믿음전환"의 구조적 형태. **데이터 모델 보류, 검증 v2. 믿음전환은 작가가 쓰는 것, 엔진이 시뮬 아님.**
- **[설계]** 소거법: 닫힌 용의자 집합(있음) + `exclude` 엣지(*알리바이=exclusion*) + all-but-one 규칙. who-슬롯을 양성추론과 협공.

### 2.9 수렴 vs 폴리센트릭 — *해결 대상 아님*
- **[판단콜→결론]** 균형은 미스터리 본래 성질, 작가 취향. 도구가 풀 문제 아님("수렴 다이얼" 제안은 철회됨).
- **[설계]** 장르가 양성 sink 하나(verdict) 고정. "스스로 작동하는 진실" 대부분 = 음성 수렴(배제/defeater로 verdict 고립에 기여). 순수 자유 텍스처 → 시트로, deduction 그래프 밖.
- **[설계]** 도구의 유일한 일 = 오인 안 하기: `checkAtomPathBelow2` 재작성 = "균일 → *역할별 조건부*"(verdict-양성 노드만 경로≥2, 위상에서 도출, 다이얼·플래그 없음). **빼는 방향.**

---

## 3. 결정 / 판단콜 / 미결

### 미확정 판단콜 (구현 전 확정)
1. **[미결]** 오독 defeasible 미충족 = hard냐 warning이냐.
2. **[미결]** socially-defeasible만 있는 오독 허용 vs self 하나 강제.
3. **[미결]** retention fan-out-spread 임계.
4. **[판단콜]** `blocks` 검증 v2 확정(데이터 모델도 보류 권고 — YAGNI).

---

## 4. 아키텍처 결정 — 고치기 vs 새로 짜기 (2026-06-04)

**세 가지를 분리해야 답이 나온다:**

1. **앱 인프라**(Next.js 라우트, `lib/streaming.ts`, `lib/projectStore.ts`, `lib/hash.ts`, `normalize` 패턴, Hook 층, OpenRouter/Gemini 연동, 감사관 패턴, UI 셸) — **유지/확장.** 스키마 무관 플러밍. 재작성 = 낭비.
2. **추론 엣지(즉시 증분, memory #1)** — **고치기(bolt-on).** `Inference`+`Graph.inferences[]`를 기존 Graph에 추가, flat atom 유지, **하류 무영향**(새 배열을 하류가 무시). blast radius 최소.
3. **풀 typed-node 모델(2.2~2.8)** — **새 스키마지만 *추가형 병행*, 프로젝트 재시작 아님.** 현재 flat `Atom`은 typed 노드로 *성장 불가*(필드가 다름), 그 변경은 하류 21곳(cards/character/auditors)으로 번짐. → 새 그래프 모듈을 곁에 짓고 점진 이관. **나중 결정.**

**[판단콜→결론]**
- 지금 당장: **고치기(extend)가 압도적으로 옳다.**
- "새로 짜기": (a) 앱 전체 = 절대 아님(플러밍 멀쩡) / (b) 그래프 데이터 모델 = 언젠가 새 스키마 필요하나 *추가형 병행*이지 재시작 아님, *나중*.
- **전면 재구조화 불필요.**
- **전방 호환 규칙(필수)**: bolt-on `Inference`는 atom *id*만 참조(느슨 결합). 미래에 atom이 typed 노드가 돼도 엣지가 node-id를 가리켜 살아남도록. flat-atom 가정을 추론층에 박지 말 것.

---

## 4.5 생성 과정 분화 (staging) — 2026-06-04

**[사실]** 현재 graph는 8000토큰 *단일 콜*이 atoms + 6단계 arc + pastEvents + cast + synopsis 전부 생성 → 불안정(v2 전부 `cards:0`, `layer` undefined 사례). 모델이 커지면 악화. → **분화 필요. 단 정당한 이음매에서만.**

**이음매 기준 두 가지**: (1) 인간 판단이 중간에 끼면 = 하드 이음매(한 콜로 불가). (2) 단일 콜이 *증거상* 불안정한 곳.

**[설계] 세분 패스** (풀 typed-node 모델 기준. 사용자 자연 작법 "관계망 먼저 / 과잉결정 범행" 반영 — 관계가 토대, 범행은 거기서 over-determined):

| 패스 | 산출 | 입력 | split 정당성 | 사이 게이트 (평가=안전레일) |
|---|---|---|---|---|
| **A 관계망** | cast + 용의자별 S노드(피해자·상호 압력) | Hook | 관계먼저 작법, 토대 | 모든 용의자 ≥1 압력 (무해 인물 금지) |
| **B 범행핵** | 중심 E(피해자·시각·장소·how, `actor=unknown`)+traces | A | reliability | 핵 완비(시각/장소/방법) |
| **C 범인+동기아크** | 범인 선택(GM) + belief→…→decision | A,B | 인간판단 여지(누가 임계 넘었나) | 범인∈cast; 결심이 how와 결합 |
| **D 배경사건** | pastEvents + partialWitness | C | reliability | 각 pastEvent↔arc stage; witness∈cast |
| **E 사실원자** | 평평 atom 풀(E 당일행동 / S 상태) | A~D | 이미 잘함, 분리 안정 | 커버리지(범행·아크·관계 분해); 용의자 secret 균형 |
| **F 추론엣지** | D노드 + AND/OR, 슬롯 `confirmedBy` | E | **하드(작가 승인 끼임)** | acyclic·reachable·슬롯 충족 [작가검수] |
| **G knownBy** | 노드별 depth-0 보유자(시트 씨앗) | E,F | reliability | 모든 노드 ≥1 인지; 범인=verdict depth-0; collective−범인 도달 |
| (H 슬롯배선) | who/how/why/when ↔ 확증증거 | F | F에 흡수 가능 | — |

**[설계] 원칙**
- **순서 = 자유 변수, topology가 lock** (memory `생성 모드 keepers`). 위는 *기본 순서*(관계먼저). crime-first 진입도 가능 — 미래엔 작가가 진입층 선택. 고정 dogma 아님.
- **각 패스 뒤 평가 게이트 = 감산 저작 안전레일**: 게이트 깨지면 다음 패스 진행 안 함 / 되돌림. ("generate→validate→proceed")
- **과오케스트레이션 경계(guillotine 재적용)**: H는 F에 흡수 가능, A·B 작법 따라 병합 가능. 패스마다 LLM콜 = 비용+상태+실패면. **8패스가 목표가 아니라 *상한*** — 증거상 이득이 비용 이길 때만 쪼갬.

**[판단콜] near-term vs future**
- **(i) near-term (extend, 선택)**: 풀 모델 없이도 *오늘의* graph 단일콜을 cast/atoms/arc **2~3패스로 쪼개** `cards:0`·undefined 신뢰성 교정 가능. "심판관 전에 산출물" 선결과제 해소.
- **(ii) future**: 위 A~G 풀 staging = typed-node *병행 신축*의 일부. 나중.
- **1차 증분(수동 bolt-on)엔 새 패스 0** — 작가가 엣지 손으로. staging 첫 실제 split = **증분 3(LLM 엣지 제안 = 패스 F)**.

---

## 5. 3티어 로드맵 + 1차 증분

- **티어 1 (지금 구현)**: 추론 엣지(AND/OR) + 파생노드, verdict 수렴(처음엔 terminal 노드 하나), 확실-버그 정적 체크(orphan·무경로·사이클·경계 min-cut), 수작업+LLM제안. → `spec.md`
- **티어 2 (다음)**: collective−범인 도달성, 적대적 min-cut, per-seat 뷰. → `spec.md` 로드맵
- **티어 3 (미래 비전, 구현 미정)**: retention 시각화, blocks/믿음전환, 오독 defeasibility, 소거 분석. → `FUTURE_VISION.md` (*각자가 사전 시각화하는 테플 실패와 함께* 기록)

### 1차 증분 분해 (A=수동 먼저, 전부 그래프 층)

> **✅ 구현 완료 (2026-06-04).** 4파일 +186/−2. 검증: `tsc --noEmit` 통과, 변경 diff lint 클린, `next dev` 부팅 + `/` HTTP 200(모듈 그래프 컴파일). 미검증: 브라우저 인터랙션(추론 추가→검증 배너 라운드트립)은 수동 확인 필요. `pushGraph`가 `...draft` 스프레드+해시 → inferences 커밋·stale 트리거 자동.
1. `lib/types.ts` — `Inference{id, conclusion, inputs[], gate:'and'|'or', basis}` + `Graph.inferences?` + `MetricViolation.kind`에 `'inference-cycle'|'inference-unreachable'`. *(골격, ~20줄)*
2. `app/page.tsx` — `GraphDraft`에 `inferences`, `graphToDraft`·`normalizeGraphDraft` 통과(수동 먼저라 기본 `[]`, 파싱 배선만). `slotLabelToId`(`:94`) 재활용 가능.
3. `components/v2/GraphReview.tsx`(272줄) — 추론 엣지 추가/삭제 UI(결론 atom + input atom들 + gate + basis). **기능 본체.**
4. `lib/graph/metrics.ts` — `checkInferenceCycle`(`checkUnlockCycle`:60 DFS 재활용) + `checkInferenceReachable`, `computeMetrics` 등록, `MetricInput`에 `inferences` 추가.

증분 2 = `checkAtomPathBelow2` 다층·역할별 재작성 + verdict 수렴. 증분 3 = LLM 2차 패스 제안.

---

## 6. 환각 방지 경계

- **읽고 확인한 파일**: `lib/types.ts`, `lib/graph/metrics.ts`(전체), `lib/prompts/graph.ts`(전체), `lib/prompts/cardsSkeleton.ts`(전체), `app/api/graph/draft/route.ts`, `app/page.tsx:47-146`(normalize). 하류 결합은 grep으로 확인(cards/character/auditors가 graph.atoms 소비).
- **읽지 않음(주장 금지)**: `cards.ts`·`character.ts`·`auditors.ts` 본문 상세, `GraphReview.tsx` 내부 구조(272줄, 분량만 확인), cards/characters API 라우트.
- **소유·권한**: 생성기 = 사용자 자산(80/20 DullG). 직접 개선 OK. 큰 변경은 DullG 의리상 정렬·통보. (capstone `금지사항 3·6`)
- **이 문서의 격**: 설계 토론 기록. 구현 진행 시 [설계]→실코드 대조 후 갱신. 철학층(`SHARED_PHILOSOPHY.md`) 불변.

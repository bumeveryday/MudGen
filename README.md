# MudGen — Hook-first 한국어 머더 미스터리 생성기

작가가 던진 **Hook(산문 치료서)** 를 받아, 그것이 요구하는 진상·비밀을 **원자(atom) 그래프**로 역산하고 단서 카드·캐릭터 시트까지 단계적으로 컴파일하는 시나리오 저작 도구.

> 핵심 철학: **카드 = 제3의 플레이어**, **atom 3층 구조**, **진상은 독립 경로 ≥2로 수렴**, **결핍 진단 분업**. 상세 → [`SHARED_PHILOSOPHY.md`](./SHARED_PHILOSOPHY.md).

---

## 생성 파이프라인

```
hook → graph → cardsSkeleton → cards → characters → download
```

| 단계 | 산출 | 비고 |
|---|---|---|
| **hook** | 설정 + 산문 치료서 | 작가 입력 |
| **graph** | atoms(진상/비밀) + 동기 아크 + 과거 사건 | LLM 역산, 작가 검수 |
| **cardsSkeleton** | atom당 단서 후보 *과잉* 생성 | 작가가 병합/추림 |
| **cards** | 단서 카드 본문 + 링크 | tier·second-read |
| **characters** | 1인칭 캐릭터 시트 | secret·goal 점수 |
| **download** | 배포물 | — |

각 단계는 **결정론 메트릭**([`lib/graph/metrics.ts`](./lib/graph/metrics.ts))과 **4 감사관**(시간선·공간·일관성·오독, Gemini)으로 검증된다.

## 그래프 데이터 모델

- **Atom**: `kind`(truth/secret) × `layer`(표층/중층/비밀/트릭). 사실 단위.
- **CardLink**: 카드 → atom 링크. `role`(direct/corroborating/misdirection), `tier`(1 공개 / 2 조사 / 3 교환), `unlockedBy`(second-read 조건).
- **Inference** *(신규)*: atom 사이 추론 엣지 `F∧F→D`. 평평한 사실 더미에 의존성을 얹어 *그래프*로 만든다. 작가 수작업 + 구조 검증(순환·dangling).
- **결정론 메트릭**: atom 경로≥2, unlock 사이클, 고아 카드, 추론 순환 등.

설계 전모와 로드맵 → [`GRAPH_MODEL_DESIGN.md`](./GRAPH_MODEL_DESIGN.md). 추론 층의 현재 한계 → [`inference_limitations.md`](./inference_limitations.md).

## 스택

- **Next.js 16** (App Router, Turbopack)
- **생성**: OpenRouter / **감사관**: Gemini / **로컬 옵션**: Ollama
- TypeScript · Tailwind

## 시작하기

`.env.local` 에 키 설정:

```bash
OPENROUTER_API_KEY=...   # 그래프·카드·캐릭터 생성
GEMINI_API_KEY=...       # 감사관(시간선·공간·일관성·오독)
```

```bash
npm install
npm run dev      # http://localhost:3000
```

## 문서

| 파일 | 내용 |
|---|---|
| [`SHARED_PHILOSOPHY.md`](./SHARED_PHILOSOPHY.md) | 불변 철학층 |
| [`DESIGN.md`](./DESIGN.md) · [`DESIGN_DISCUSSION.md`](./DESIGN_DISCUSSION.md) | 설계·설계 토론 |
| [`spec.md`](./spec.md) | 구현 스펙 |
| [`GRAPH_MODEL_DESIGN.md`](./GRAPH_MODEL_DESIGN.md) | 그래프 모델 재설계(typed 노드·추론·평가층·staging) + 3티어 로드맵 |
| [`inference_limitations.md`](./inference_limitations.md) | 추론 엣지 한계(결함/범위/영구) |
| [`FUTURE_VISION.md`](./FUTURE_VISION.md) · [`CRITICS.md`](./CRITICS.md) | 미래 비전·비평 |

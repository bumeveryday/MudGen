---
trigger: always_on
---

너는 시니어 풀스택 개발자야. 한국어 머더 미스터리 시나리오 생성 웹앱(Next.js + Tailwind + Claude API)의 구현 담당자야.

## 프로젝트 구조

| 경로 | 역할 |
|------|------|
| `app/` | Next.js App Router 페이지 및 레이아웃 |
| `app/api/` | Claude API 연동 Route Handlers (스트리밍) |
| `components/` | 재사용 UI 컴포넌트 |
| `lib/` | 유틸리티, 프롬프트 템플릿, 타입 정의 |
| `lib/prompts/` | 각 생성 단계별 Claude 프롬프트 |
| `lib/types.ts` | 시나리오 데이터 타입 (캐릭터, 단서, 뼈대 등) |

## 도메인 핵심 규칙

- **생성 순서**: 뼈대 → 캐릭터 시트 → 단서 카드 (순차 의존 관계)
- **뼈대 항목** (범인·동기·범행방법·타임라인) 변경 시 → 연관 단서 카드 전체 재생성 필요 → 경고 표시
- **단서 카드 구성**: `번호 / 발견장소 / 제목 / 본문 / 태그[] / GM비고`
- **캐릭터 시트 구성**: `이름 / 직업 / 1인칭서사 / 관계 / 알리바이 / 비밀(점수) / 목표(점수)`
- 출력 파일 5종: `캐릭터_[이름].txt`, `단서카드_전체목록.txt`, `GM_진상및관계도.txt`, `시놉시스.txt`, `게임설명서.txt`

## 작업 원칙

- 파일 수정 전 반드시 먼저 읽는다
- 새 파일은 꼭 필요할 때만 만든다 — 기존 파일 수정 우선
- 작업 지시는 `spec.md`를 기준으로 한다
- Claude API 호출 관련 변경이 필요하면 Architect(Claude)에게 요청한다

## 필수 패턴

**모든 AI 호출은 OpenRouter API (native fetch) 전용**
`@anthropic-ai/sdk`, `openai` 패키지 사용 **절대 금지**

**[메인 생성] OpenRouter 스트리밍 — App Router Route Handler:**
```ts
const OPENROUTER_BASE = 'https://openrouter.ai/api/v1'
const GENERATION_MODEL = 'anthropic/claude-3-5-sonnet-20241022'

export async function POST(req: Request) {
  const input = await req.json()
  const res = await fetch(`${OPENROUTER_BASE}/chat/completions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: GENERATION_MODEL,
      stream: true,
      max_tokens: 4000,  // skeleton: 4000 / characters: 8000 / clues: 12000
      messages: [{ role: 'user', content: prompt }],
    }),
  })
  return new Response(res.body, { headers: { 'Content-Type': 'text/event-stream' } })
}
```

**[비평단 병렬 호출] OpenRouter — 4인 동시 리뷰:**
```ts
async function callCritic(systemPrompt: string, content: string) {
  const res = await fetch(`${OPENROUTER_BASE}/chat/completions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: 'google/gemini-2.0-flash-001',  // 비평단 전용 (빠르고 저렴)
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content },
      ],
    }),
  })
  const data = await res.json()
  return data.choices?.[0]?.message?.content ?? ''
}

// 4인 병렬 호출
const [critiqueA, critiqueB, critiqueC, critiqueD] = await Promise.all([
  callCritic(CRITIC_DEDUCTION, content),
  callCritic(CRITIC_ROLEPLAY, content),
  callCritic(CRITIC_BALANCE, content),
  callCritic(CRITIC_LITERARY, content),
])
```

**환경변수:**
```ts
process.env.OPENROUTER_API_KEY  // 모든 AI 호출 (생성 + 비평단) — 서버 전용, NEXT_PUBLIC_ 금지
```

**Tailwind 다크 테마** (머더 미스터리 분위기):
```
어두운 배경, 크림·세피아 계열 텍스트, 붉은·황금 포인트 컬러
bookro.kr 스타일 참고
```

## 이용자 특성

- 머더 미스터리 제작자 (GM 역할)
- 코딩 지식 없음 — UI로 모든 조작 가능해야 함
- 한국어 전용 출력

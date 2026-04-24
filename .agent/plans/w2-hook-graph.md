# W2 — Hook 입력 + Graph 초안 API·UI

**선행**: W1 완료
**병렬**: W3 와 동시 진행 가능
**담당**: scout 위임
**참조**: `spec.md` §3.1, §3.2, §4, §8 (Step 1·2)

---

## 목적

작가가 산문 치료서 + 기본 설정으로 Hook 을 입력하고, LLM 이 atom slot·Fact 초안과 등장인물·synopsis 를 Graph 로 제안. 작가가 atom 을 항목별로 수락/수정/재생성/삭제하고 다음 단계로 진입.

---

## 산출물

### 신규 파일

- `lib/prompts/v2/graphDraft.ts` — Graph 초안 생성 시스템·유저 프롬프트
- `lib/utils-v2.ts` — SSE 스트리밍 파서 (`readSSE`) + `parseJSON` 재구현
- `app/api/v2/graph/draft/route.ts` — SSE 스트리밍 엔드포인트
- `app/api/v2/projects/route.ts` — v2 프로젝트 CRUD (`createProject`/`listProjects` 래핑)
- `app/api/v2/projects/[id]/route.ts` — 읽기·Hook 업데이트
- `components/v2/HookInputForm.tsx` — Step 1
- `components/v2/GraphDraftPanel.tsx` — Step 2 (atom 리스트·수락/수정/재생성/삭제·수동 추가)
- `components/v2/AtomRow.tsx` — atom 한 줄 편집 서브컴포넌트
- `app/v2/page.tsx` — v2 전용 진입 페이지 (W9 까지 전용 유지, 최종에 `/` 로 이전)

### 수정 없음

v1 파일 (`app/page.tsx`, `app/api/generate/*` 등) 은 건드리지 않음.

---

## 데이터 계약

### Step 1 → Step 2 경로

1. 사용자가 `HookInputForm` 제출 → `POST /api/v2/projects` body `{ hook: Omit<Hook, 'id'|'hash'|'createdAt'> }` → 응답 `{ project: ScenarioProject }`
2. 자동으로 Step 2 로 이동하면서 `POST /api/v2/graph/draft` 를 호출
3. 스트리밍 수신 → JSON 완성 → `POST /api/v2/projects/[id]` body `{ op: 'push-graph', data: <draft> }` 로 저장

### `POST /api/v2/graph/draft`

- **요청 body**: `{ hook: Hook }`
- **응답**: SSE. delta 이벤트는 `{ type: 'delta', text: string }`, 완료는 `{ type: 'done', graph: GraphDraft }`
- **GraphDraft 형태** (hash/id/createdAt 제외):
  ```ts
  interface GraphDraft {
    atoms: Array<Omit<Atom, 'id'> & { tempId: string }>
    playerNames: string[]
    victim: { name: string; job: string; description: string }
    npcs: NpcCharacter[]
    murderer: string
    synopsis: string
    containment: string
  }
  ```
  - 생성 후 클라이언트에서 `tempId` 를 실제 `id: genId('atom')` 로 교체해 `pushGraph` 호출

### `POST /api/v2/projects`

- body `{ hook: Omit<Hook, 'id'|'hash'|'createdAt'> }`
- `createProject(hook)` 호출 후 `Response.json({ project })`

### `GET /api/v2/projects/[id]`

- `readProject(id)` → 없으면 404, 있으면 `{ project }`

### `PATCH /api/v2/projects/[id]`

- body 는 discriminated union:
  ```ts
  type PatchOp =
    | { op: 'update-hook'; hook: Omit<Hook, 'id'|'hash'|'createdAt'> }
    | { op: 'push-graph'; data: Omit<Graph, 'id'|'hash'|'createdAt'|'hookHash'> }
    | { op: 'set-active'; layer: 'graph' | 'cards' | 'characters'; versionId: string }
  ```
- W4·W6 에서 `push-cards`, `push-characters`, `patch-character` 등 추가됨

---

## 프롬프트 설계 (`graphDraft.ts`)

### 시스템 프롬프트 뼈대 (scout 은 초안 쓰고 Claude 가 마감)

1. 역할: "머더 미스터리 설계자. 작가가 쓴 산문 치료서(Hook)를 받아 atom slot + Fact 골자 목록, 등장인물, synopsis, containment 를 제안"
2. 원칙:
   - atom 에 원자 하나(truth 또는 secret)만 담는다. 여러 사실을 섞지 말 것
   - secret atom 은 owner (캐릭터 이름) 필수
   - truth atom 은 범행 핵심 (동기·방법·타임라인·현장 조건) 을 원자화
   - Fact 는 검증 가능한 문장 ("C 가 회사에서 200만원 횡령, 경리부 장부에 흔적") 수준. 감정·서사는 포함하지 않음 (캐릭터 단계에서 채움)
   - 각 캐릭터 (playerNames 중 범인 제외) 에 **비밀 atom ≥ 1개**
   - `containment` 는 경찰 개입 없이 자체 조사하는 구체 이유
3. 출력: JSON 한 덩어리. 설명 문장·마크다운 금지. 구조:
   ```json
   {
     "atoms": [
       { "tempId": "a1", "kind": "truth", "status": "fact", "slotLabel": "살인 동기", "fact": "...", "origin": "llm-suggested" },
       { "tempId": "a2", "kind": "secret", "status": "fact", "owner": "이수민", "slotLabel": "이수민의 비밀", "fact": "...", "origin": "llm-suggested" }
     ],
     "playerNames": ["이수민", "박준하", "..."],
     "victim": { "name": "...", "job": "...", "description": "..." },
     "npcs": [ { "name": "...", "role": "...", "description": "...", "knowledge": "..." } ],
     "murderer": "이수민",
     "synopsis": "...",
     "containment": "..."
   }
   ```

### 유저 프롬프트

```
[Hook 치료서]
{hook.prose}

[기본 설정]
장르: {hook.genre} / 톤: {hook.mood} / 인원: {hook.playerCount}
배경: {hook.setting} / 우선순위: {hook.priority}

[트릭 요약]  ← hook.trickSketch 있을 때만
{hook.trickSketch}

[관계 요약]  ← hook.keyRelations 있을 때만
{hook.keyRelations}

위 Hook 을 기반으로 Graph 초안 JSON 을 생성하라. truth atom ≥ 3, secret atom ≥ (플레이어 수 - 1).
```

---

## UI 세부

### `HookInputForm` (Step 1)

- `prose` textarea — "산문 치료서" 라벨, placeholder 로 예시 한 단락, 최소 300자 권장 가이드
- 기본 설정: `playerCount` (4/5/6 라디오), `genre` (modern/fantasy), `mood` (comic/serious/dark), `priority` (deduction/roleplay/balanced), `setting` (input)
- 선택 필드: `trickSketch` textarea, `keyRelations` textarea — 접힘 상태로 시작
- Submit 버튼: "Graph 초안 생성" — 클릭 시 `/api/v2/projects` POST → 성공 시 Step 2 이동 + draft 스트리밍 시작

### `GraphDraftPanel` (Step 2)

- 상단: Hook 요약 (접힘) + "Hook 수정" 버튼 (열면 Step 1 폼으로 돌아가 `updateHook` 호출 → 경고: graph 재생성 필요)
- 중간: `atoms` 리스트. 각 항목은 `AtomRow`
- 하단: Victim / Murderer / Synopsis / Containment / NPC 편집 섹션 — 단순 textarea·input
- 우측 고정 버튼: [전체 재생성] [다음 단계 (Cards 생성)]
- 스트리밍 중: 상태 배지 "LLM 생성 중...". 완료되면 panel 편집 가능 상태로 전환

### `AtomRow`

한 atom 에 대해 행 단위 조작:

```
[■] [kind 배지] [owner input if secret] [slotLabel input] [fact textarea]
    [Accept] [Edit] [Regenerate] [Delete]
```

- **Accept**: `origin: 'author-edited-llm'` 인 경우 확정만. 표시 상태를 녹색 배지로
- **Edit**: fact textarea 를 편집 가능 모드로. 저장 시 `origin: 'author-edited-llm'`
- **Regenerate**: 이 atom 하나만 LLM 재요청 (별도 엔드포인트는 v2 에선 미구현 — 전체 재생성으로 대체). 또는 편집으로 대체. 일단 UI 에만 두고 동작은 "수동 편집 유도"
- **Delete**: 리스트에서 제거
- 하단에 `[+ 수동 atom 추가]` — 빈 atom 하나 삽입 (`origin: 'author'`)

**주의**: MVP 에선 "개별 atom 재생성 API" 를 구현하지 않는다. 버튼 노출은 v2 개발 수순에 남겨두고, 지금은 툴팁 "v2 에서 지원 예정" 이라 표기하거나 비활성. 과도한 기능 넣지 말 것.

### 페이지 라우팅

`/v2` 경로에 전용 페이지 (`app/v2/page.tsx`). 내부에 Step 1~5 를 탭·스텝으로 관리. W2 범위는 Step 1·2 만. 나머지 Step 은 placeholder.

---

## 검증 체크리스트 (scout 이 완료 보고 전 확인)

- [ ] `npx tsc --noEmit` 에러 0
- [ ] `npm run dev` 기동 → `/v2` 접속 → Step 1 폼 제출 가능
- [ ] 제출 후 프로젝트 파일 `data/projects-v2/proj_*.json` 생성 확인
- [ ] Graph 초안 스트리밍 수신 및 JSON 파싱 성공
- [ ] `pushGraph` 후 파일 내 `graphHistory.length === 1`, `activeGraphId` 가 올바르게 지정
- [ ] atom 개별 Edit/Delete 동작
- [ ] Hook 수정 → Graph stale 배지 표시 (배지 구현은 W8 이지만, `computeStale` 호출 자리는 미리 준비)
- [ ] v1 파일 건드리지 않았음 확인 (`git diff --stat` 로 v1 경로 없음)

---

## scout 위임 프롬프트 템플릿

```
참조: .agent/plans/IMPLEMENTATION.md (공통 규칙), .agent/plans/w2-hook-graph.md (이 W 의 상세 스펙), spec.md (§3.1·3.2·4·8 의 Step 1·2)

작업: W2 전체 구현.
- 파일 구조: 이 스펙의 "산출물" 섹션 참조
- 프롬프트 초안은 scout 이 작성. Claude 가 이후 마감 예정
- v1 파일 건드리지 말 것
- 완료 시 "검증 체크리스트" 전부 통과 상태로 보고

완료 보고 형식: 변경 파일 리스트 + 체크리스트 응답 + 알려진 제약·가정
```

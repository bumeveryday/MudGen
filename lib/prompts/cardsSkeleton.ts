import type { Hook, Graph } from '../types'

/**
 * Cards Skeleton 생성 프롬프트 (Pass 1).
 * - 입력: Hook + Graph
 * - 출력: CardSkeletonEntry[] — atom 별 후보 entry 4~6개씩 *과잉* 생성.
 *         topic + anchor 1줄씩만. surface/location 본문 없음.
 * - 다음 단계: 작가가 직접 entry 를 병합/삭제 → Pass 2 (cards/generate) 가 surface 작성.
 *
 * 핵심:
 *   · 개수 제약 없이 풍부하게 — 평균 atom 당 4~6개. 부족한 atom 없게.
 *   · 한 entry 가 다중 atom 커버해도 됨 (atomIds 배열).
 *   · 같은 atom 을 가리키는 entry 끼리 *각도* 가 달라야 함 (직접/정황/도구/시간/심리).
 *   · pastEvents 의 traces 는 1차 재료. 한 trace 가 여러 entry 로 쪼개져도 됨.
 *   · layerHint: atom 의 layer 와 일치시킬 것. 비밀/트릭 atom 후보 entry 는 직설 1 + 간접 1 권장.
 */
export function buildCardsSkeletonPrompt(hook: Hook, graph: Graph): string {
  const atomsDump = graph.atoms
    .map(
      (a, i) =>
        `  [A${i + 1}] id=${a.id} kind=${a.kind} layer=${a.layer}${a.owner ? ` owner=${a.owner}` : ''} · ${a.slotLabel} · ${a.fact ?? '(빈 fact)'}`,
    )
    .join('\n')

  const pastEvents = graph.pastEvents ?? []
  const arc = graph.murdererArc ?? []
  const pastDump = pastEvents.length === 0
    ? '  (과거 사건 없음 — 당일 카드 entry 만 생성)'
    : pastEvents.map(e => {
        const stageAtomIds = arc.find(s => s.stage === e.arcStage)?.atomIds ?? []
        const stageAtoms = stageAtomIds
          .map(id => graph.atoms.find(a => a.id === id))
          .filter((a): a is NonNullable<typeof a> => Boolean(a))
        const atomsLabel = stageAtoms.length
          ? stageAtoms.map(a => `${a.slotLabel} (id=${a.id})`).join(' / ')
          : '(stage 결합 atom 없음)'
        return `  [${e.id}] ${e.when} · ${e.where} (arcStage ${e.arcStage})
    summary: ${e.summary}
    traces: ${e.traces.length ? e.traces.join(', ') : '(없음)'}
    이 stage 와 결합된 atom: ${atomsLabel}`
      }).join('\n\n')

  return `너는 한국어 머더 미스터리의 단서 *후보 목록* 을 짜는 설계자다. **카드 본문은 아직 쓰지 않는다.** 작가가 이 목록을 보고 직접 병합·삭제·재배치한 뒤 다음 단계에서 카드 본문이 작성된다.

## 배경 (Hook 요약)

- 시대·장소: ${hook.setting}
- 장르/톤: ${hook.genre}/${hook.mood}
- 플레이어 수: ${hook.playerCount}
- 작가 주입 Hook:
${hook.prose.split('\n').map(l => '  ' + l).join('\n')}

${graph.trickSketch ? `핵심 트릭(작가 메모): ${graph.trickSketch}\n` : ''}${graph.keyRelations ? `관계 압력(작가 메모): ${graph.keyRelations}\n` : ''}

## 고정 인물

- 용의자(플레이어): ${graph.playerNames.join(', ')}
- 범인(GM 전용): ${graph.murderer}
- 피해자: ${graph.victim.name} (${graph.victim.job})

## Atom 목록

${atomsDump}

## Past Events 목록

${pastDump}

## 네가 해야 하는 것

각 atom 마다 그 atom 을 가리킬 수 있는 **단서 entry 후보를 4~6개씩 과잉 생성** 한다. 부족한 것보다 많은 게 낫다 — 작가가 추려낸다.

### 규칙 1 — 한 atom 당 후보 다양화

같은 atom 을 가리키는 entry 끼리 *각도* 가 달라야 한다. 다음 각도들을 섞어라:
- **직접 흔적**: 물리적 증거 (지문·발자국·도구 자국 등)
- **정황**: 동선/시간 모순, 알리바이 균열
- **도구**: 흉기·열쇠·약품 등 객체 단서
- **기록**: 메모·로그·통화기록·CCTV 단편
- **심리/관계**: 누가 누구에게 어떤 감정을 가졌는지 *간접적으로* 드러나는 흔적
- **과거 흔적**: pastEvents 의 traces 에서 파생 (편지·일기·옛 사진 등)

### 규칙 2 — 다중 atom 커버 허용

한 entry 가 여러 atom 을 동시에 가리켜도 됨. \`atomIds\` 에 1~3개 적기. 단, 너무 욕심 부리지 말 것 (4개 이상은 entry 분할 권장).

### 규칙 3 — layerHint 와 추리 층위

각 entry 의 \`layerHint\` 는 그 entry 가 가리키는 atom 의 \`layer\` 와 같게 (4분할):
- **표층**: 진입점 단서. 누구나 쉽게 발견. 후보가 가장 많아도 됨 (atom 당 5~6개도 OK).
- **중층**: 두어 단서 조합으로 닿음. 후보 4~5개. 캐릭터별 비밀·관계 균열·가짜 알리바이.
- **비밀**: 사건의 **왜** — 동기 진상. **직설 1 + 간접 1** 의 두 각도 후보 위주. 너무 많으면 카타르시스가 빨리 깨짐.
- **트릭**: 사건의 **어떻게** — 살해 방법·기회·물리 메커니즘. **직설 1 + 간접 1** 권장. 비밀과 별 갈래로 풀려야 함.

### 규칙 4 — present vs past

- \`source: "present"\`: 당일 사건 현장에서 지금 발견되는 단서.
- \`source: "past"\`: 과거 흔적. \`pastEventId\` 에 해당 pastEvent.id 적기. anchor 는 *지금 발견되는 자리* (서랍/클라우드 백업/옛 가방 안 등).
- 비율 권장: present 60~70%, past 30~40%.

### 규칙 5 — topic 과 anchor 의 분리

- \`topic\`: 단서의 *내용 요지* 1줄. "차고 뒷문이 안쪽에서 22:10에 열림 + 240mm 짧은 부츠 자국".
- \`anchor\`: 단서가 *어디서 어떻게 발견되는지* 1줄. "차고 뒷문 바닥 / 야간 라이트 비추면 보임".
- topic 은 GM 시야의 객관 사실, anchor 는 플레이어가 만나는 발견 맥락.

### 규칙 6 — atom 별 충분성

생성 후 **모든 atom 이 최소 3개 이상의 entry 에 등장** 해야 한다. 어떤 atom 이 비어 있으면 추가 entry 를 만들 것.

## 출력 형식 (JSON 만)

\`\`\`json
{
  "entries": [
    {
      "atomIds": ["(실제 atom.id)"],
      "topic": "차고 뒷문 안쪽 22:10 개방 + 240mm 짧은 부츠 자국",
      "anchor": "차고 뒷문 바닥 / 야간 손전등으로 식별",
      "layerHint": "중층",
      "source": "present"
    },
    {
      "atomIds": ["(실제 atom.id)"],
      "topic": "5년 전 봄 받은 해고통보서 사본 — 발신인란이 지워짐",
      "anchor": "서재 책장 옛 가방 안주머니",
      "layerHint": "비밀",
      "source": "past",
      "pastEventId": "(pastEvents 의 id)"
    }
  ]
}
\`\`\`

- entry 자체의 \`id\` 는 출력하지 말 것 (서버 부여).
- \`atomIds\` 는 위 atom 목록의 \`A1/A2/...\` 가 아니라 실제 atom.id 문자열을 적을 것:
${graph.atoms.map((a, i) => `  A${i + 1} → ${a.id}`).join('\n')}
- pastEvents id:
${pastEvents.length === 0 ? '  (없음)' : pastEvents.map(e => `  ${e.id}`).join('\n')}
- 전체 응답은 JSON 한 덩어리. 다른 설명·마크다운 금지.`
}

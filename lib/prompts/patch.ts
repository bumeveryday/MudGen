import type { Hook, Graph, Card, CharacterSheet, AuditIssue } from '../types'

/**
 * Character 2패스 패치 프롬프트 (spec §4 [4] 2패스).
 * 입력: 전체 문맥 + 감사관 issues + targetCharacter.
 * 출력: 패치된 CharacterSheet (Narrative 만 수정, Fact 불변).
 *
 * 원칙:
 *   · secrets[].atomId 는 고정. secrets[].content 의 narrative 만 조정.
 *   · atom.fact 자체는 건드리지 않음.
 *   · 감사관 issues 중 이 캐릭터 해당 건만 반영 (where 필드로 판단).
 */
export function buildCharacterPatchPrompt(
  hook: Hook,
  graph: Graph,
  cards: Card[],
  current: CharacterSheet,
  issues: AuditIssue[],
): string {
  const relevantIssues = issues.filter(i =>
    i.where.includes(current.name) || i.where === 'overall',
  )

  return `너는 한국어 머더 미스터리 시나리오 작가다. 캐릭터 시트 **"${current.name}"** 에 대해 감사관이 지적한 모순만 **최소 수정** 으로 고쳐라.

## 불변 (절대 바꾸지 말 것)

- \`name\`, \`job\`, \`isMurderer\`, \`secrets[].atomId\`, \`secrets[].points\`, \`goals[].points\` 는 현재 값 유지.
- 해당 atom 의 **사실(fact)** 내용은 그대로 반영해야 함 (narrative 감정·표현만 조정).
- 다른 용의자의 비밀은 계속 모르는 상태 유지.

## 허용되는 수정

- \`background\`, \`dayOf\`, \`relationships\`, \`alibi\`, \`introduction\` 의 문장 수정/삭제/추가
- \`secrets[].content\` 의 narrative 문장 수정
- \`goals[].content\` 의 문장 수정
- 필요하면 \`goals\` 항목 1개 추가/삭제

## 배경 (참고)

- Hook:
${hook.prose.split('\n').map(l => '  ' + l).join('\n')}
- 범인: ${graph.murderer} ${graph.murderer === current.name ? '← 이 캐릭터가 범인' : ''}
- 같이 모인 용의자: ${graph.playerNames.join(', ')}

## 현재 시트 (이것을 고침)

\`\`\`json
${JSON.stringify(current, null, 2)}
\`\`\`

## 감사관이 이 캐릭터에 지적한 문제

${relevantIssues.length
  ? relevantIssues.map((iss, i) => `${i + 1}. [${iss.severity}] ${iss.where}
   이유: ${iss.reason}`).join('\n\n')
  : '(이 캐릭터 관련 직접 지적 없음 — overall 이슈만 반영)'}

${issues.length > relevantIssues.length
  ? `\n## 참고: 다른 캐릭터·카드 이슈 ${issues.length - relevantIssues.length}건 (직접 수정 대상 아니지만 모순 증폭 방지 목적)\n\n${issues.filter(i => !relevantIssues.includes(i)).map((iss, i) => `- ${iss.where}: ${iss.reason}`).join('\n')}`
  : ''}

## 출력

**수정된 전체 CharacterSheet JSON 한 덩어리.** 변경하지 않은 필드도 원문 그대로 포함할 것.

\`\`\`json
{
  "name": "...", "job": "...", "isMurderer": ...,
  "background": "...", "dayOf": "...",
  "relationships": "...", "alibi": "...",
  "secrets": [...], "goals": [...], "introduction": "..."
}
\`\`\`

JSON 외 텍스트·마크다운 금지. 최소 수정 원칙 — 지적된 모순만 해소, 나머지는 현 시트 유지.`
}

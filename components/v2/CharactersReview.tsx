'use client'

import { useState, useMemo } from 'react'
import type {
  CharacterSheet, Secret, Goal, AuditReport, AuditorResult, AuditIssue, AuditSeverity,
} from '@/lib/types'

export type CharactersDraft = { sheets: CharacterSheet[] }

export interface CharactersReviewProps {
  playerNames: string[]
  draft: CharactersDraft
  onChange: (d: CharactersDraft) => void
  report: AuditReport | null
  onRunAudit: () => void
  onPatch: (characterName: string, issues: AuditIssue[]) => void
  onRegenerate: (characterName: string) => void
  onConfirm: () => void
  busy?: boolean
  patching?: string | null
}

function sevBg(sev: AuditSeverity): string {
  switch (sev) {
    case 'blocking': return 'bg-red-900/60 text-red-200'
    case 'warning': return 'bg-yellow-900/40 text-yellow-200'
    case 'suggestion': return 'bg-neutral-700/50 text-neutral-300'
  }
}

function sevBadge(sev: AuditSeverity): string {
  switch (sev) {
    case 'blocking': return 'BLOCK'
    case 'warning': return 'WARN'
    case 'suggestion': return 'TIP'
  }
}

export function CharactersReview({
  playerNames,
  draft,
  onChange,
  report,
  onRunAudit,
  onPatch,
  onRegenerate,
  onConfirm,
  busy = false,
  patching = null,
}: CharactersReviewProps) {
  const [currentName, setCurrentName] = useState<string>(playerNames[0] ?? '')
  const [prevPlayerNames, setPrevPlayerNames] = useState(playerNames)

  if (playerNames !== prevPlayerNames) {
    setPrevPlayerNames(playerNames)
    if (!playerNames.includes(currentName) && playerNames.length > 0) {
      setCurrentName(playerNames[0])
    }
  }

  const currentSheet = useMemo<CharacterSheet | null>(
    () => draft.sheets.find(s => s.name === currentName) ?? null,
    [draft.sheets, currentName],
  )

  function updateSheet(patch: Partial<CharacterSheet>) {
    onChange({
      sheets: draft.sheets.map(s => (s.name === currentName ? { ...s, ...patch } : s)),
    })
  }

  function updateSecret(atomId: string, patch: Partial<Secret>) {
    if (!currentSheet) return
    updateSheet({
      secrets: currentSheet.secrets.map(s =>
        s.atomId === atomId ? { ...s, ...patch } : s,
      ),
    })
  }

  function updateGoal(i: number, patch: Partial<Goal>) {
    if (!currentSheet) return
    updateSheet({
      goals: currentSheet.goals.map((g, idx) => (idx === i ? { ...g, ...patch } : g)),
    })
  }

  function addGoal() {
    if (!currentSheet) return
    updateSheet({ goals: [...currentSheet.goals, { content: '', points: 10 }] })
  }

  function removeGoal(i: number) {
    if (!currentSheet) return
    updateSheet({ goals: currentSheet.goals.filter((_, idx) => idx !== i) })
  }

  function issuesForChar(name: string): AuditIssue[] {
    if (!report) return []
    return report.results.flatMap(r =>
      r.issues.filter(i => i.where.toLowerCase().includes(name.toLowerCase())),
    )
  }

  function issuesByKindForChar(name: string): Array<{ kind: AuditorResult['kind']; issues: AuditIssue[] }> {
    if (!report) return []
    return report.results.map(r => ({
      kind: r.kind,
      issues: r.issues.filter(i => i.where.toLowerCase().includes(name.toLowerCase())),
    }))
  }

  function issueCounts(name: string) {
    const iss = issuesForChar(name)
    return {
      blocking: iss.filter(i => i.severity === 'blocking').length,
      warning: iss.filter(i => i.severity === 'warning').length,
      suggestion: iss.filter(i => i.severity === 'suggestion').length,
      total: iss.length,
    }
  }

  const filteredIssues = issuesForChar(currentName)
  const filteredByKind = issuesByKindForChar(currentName)
  const hasBlockingAnywhere = report
    ? report.results.some(r => r.issues.some(i => i.severity === 'blocking'))
    : false
  const allCharactersGenerated = playerNames.every(p => draft.sheets.some(s => s.name === p))

  return (
    <div className="space-y-4">
      {/* 탭 바 */}
      <div className="flex gap-1 overflow-x-auto border-b border-amber-900/40 pb-1">
        {playerNames.map(name => {
          const exists = draft.sheets.some(s => s.name === name)
          const counts = issueCounts(name)
          const active = name === currentName
          return (
            <button key={name} onClick={() => setCurrentName(name)} disabled={busy}
              className={[
                'px-3 py-2 text-sm rounded-t transition whitespace-nowrap relative font-serif',
                active
                  ? 'bg-amber-900/30 text-amber-200 border-x border-t border-amber-700/50'
                  : 'text-amber-300/80 hover:text-amber-200 hover:bg-neutral-800/40',
              ].join(' ')}>
              {name}
              {!exists && <span className="ml-2 text-xs text-red-400">(미생성)</span>}
              {counts.total > 0 && (
                <span className={[
                  'ml-2 px-1.5 py-0.5 text-[10px] rounded',
                  counts.blocking > 0 ? 'bg-red-700 text-red-100' :
                  counts.warning > 0 ? 'bg-yellow-700 text-yellow-100' :
                  'bg-neutral-600 text-neutral-100',
                ].join(' ')}>
                  {counts.total}
                </span>
              )}
            </button>
          )
        })}
      </div>

      {/* 메인 */}
      {currentSheet === null ? (
        <section className="bg-neutral-900/60 border border-amber-900/30 rounded p-6 text-center">
          <p className="text-neutral-400 mb-4">
            &quot;{currentName}&quot; 시트가 아직 생성되지 않았습니다.
          </p>
          <button
            onClick={() => onRegenerate(currentName)}
            disabled={busy}
            className="px-4 py-2 bg-amber-700 hover:bg-amber-600 text-amber-50 rounded text-sm disabled:opacity-50"
          >
            {busy ? '생성 중…' : `${currentName} 시트 생성`}
          </button>
        </section>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {/* 편집 패널 */}
          <section className="lg:col-span-2 bg-neutral-900/60 border border-amber-900/30 rounded p-4 space-y-3">
            <div className="flex items-center gap-2">
              <h3 className="text-amber-300 font-serif text-lg">{currentSheet.name}</h3>
              <span className={[
                'px-2 py-0.5 text-xs rounded',
                currentSheet.isMurderer ? 'bg-red-900/60 text-red-200' : 'bg-neutral-700 text-neutral-200',
              ].join(' ')}>
                {currentSheet.isMurderer ? '범인' : '용의자'}
              </span>
            </div>

            <label className="text-xs text-amber-200 block">
              직업
              <input type="text" value={currentSheet.job}
                onChange={e => updateSheet({ job: e.target.value })}
                className="w-full p-2 mt-1 rounded bg-neutral-950 border border-amber-900/40 text-neutral-100 text-sm" />
            </label>

            <label className="text-xs text-amber-200 block">
              background (1인칭 배경)
              <textarea value={currentSheet.background}
                onChange={e => updateSheet({ background: e.target.value })}
                rows={8}
                className="w-full p-2 mt-1 rounded bg-neutral-950 border border-amber-900/40 text-neutral-100 text-sm" />
            </label>

            <label className="text-xs text-amber-200 block">
              dayOf (사건 당일 실제 행적)
              <textarea value={currentSheet.dayOf}
                onChange={e => updateSheet({ dayOf: e.target.value })}
                rows={5}
                className="w-full p-2 mt-1 rounded bg-neutral-950 border border-amber-900/40 text-neutral-100 text-sm" />
            </label>

            <label className="text-xs text-amber-200 block">
              relationships (다른 용의자와의 관계)
              <textarea value={currentSheet.relationships}
                onChange={e => updateSheet({ relationships: e.target.value })}
                rows={4}
                className="w-full p-2 mt-1 rounded bg-neutral-950 border border-amber-900/40 text-neutral-100 text-sm" />
            </label>

            <label className="text-xs text-amber-200 block">
              alibi (공식 주장)
              <textarea value={currentSheet.alibi}
                onChange={e => updateSheet({ alibi: e.target.value })}
                rows={3}
                className="w-full p-2 mt-1 rounded bg-neutral-950 border border-amber-900/40 text-neutral-100 text-sm" />
            </label>

            <label className="text-xs text-amber-200 block">
              introduction (게임 시작 소개 대사)
              <textarea value={currentSheet.introduction}
                onChange={e => updateSheet({ introduction: e.target.value })}
                rows={3}
                className="w-full p-2 mt-1 rounded bg-neutral-950 border border-amber-900/40 text-neutral-100 text-sm" />
            </label>

            <div className="pt-2 border-t border-amber-900/30 space-y-2">
              <h4 className="text-sm text-amber-300 font-serif">Secrets (atom 고정)</h4>
              {currentSheet.secrets.length === 0 && (
                <div className="text-xs text-neutral-500">이 캐릭터에게 할당된 secret atom 없음</div>
              )}
              {currentSheet.secrets.map(secret => (
                <div key={secret.atomId} className="p-2 bg-neutral-950/70 border border-amber-900/40 rounded space-y-2">
                  <div className="flex justify-between items-center">
                    <span className="text-[10px] text-neutral-400">atomId: <code className="text-amber-300">{secret.atomId}</code></span>
                    <label className="text-xs text-amber-200 flex items-center gap-1">
                      points
                      <input type="number" min={5} max={20} value={secret.points}
                        onChange={e => updateSecret(secret.atomId, { points: parseInt(e.target.value) || 0 })}
                        className="w-16 p-1 rounded bg-neutral-900 border border-amber-900/40 text-neutral-100 text-xs" />
                    </label>
                  </div>
                  <textarea value={secret.content}
                    onChange={e => updateSecret(secret.atomId, { content: e.target.value })}
                    rows={3}
                    className="w-full p-2 rounded bg-neutral-900 border border-amber-900/40 text-neutral-100 text-sm" />
                </div>
              ))}
            </div>

            <div className="pt-2 border-t border-amber-900/30 space-y-2">
              <div className="flex justify-between items-center">
                <h4 className="text-sm text-amber-300 font-serif">Goals</h4>
                <button onClick={addGoal} className="text-xs px-2 py-1 bg-amber-900/40 rounded text-amber-200 hover:bg-amber-900/60">+ goal</button>
              </div>
              {currentSheet.goals.map((goal, i) => (
                <div key={i} className="p-2 bg-neutral-950/70 border border-amber-900/40 rounded space-y-2">
                  <div className="flex justify-between items-center">
                    <span className="text-[10px] text-neutral-400">goal #{i + 1}</span>
                    <div className="flex items-center gap-2">
                      <label className="text-xs text-amber-200 flex items-center gap-1">
                        points
                        <input type="number" min={5} max={15} value={goal.points}
                          onChange={e => updateGoal(i, { points: parseInt(e.target.value) || 0 })}
                          className="w-16 p-1 rounded bg-neutral-900 border border-amber-900/40 text-neutral-100 text-xs" />
                      </label>
                      <button onClick={() => removeGoal(i)} className="text-xs text-red-400 hover:text-red-300">삭제</button>
                    </div>
                  </div>
                  <textarea value={goal.content}
                    onChange={e => updateGoal(i, { content: e.target.value })}
                    rows={2}
                    className="w-full p-2 rounded bg-neutral-900 border border-amber-900/40 text-neutral-100 text-sm" />
                </div>
              ))}
              {currentSheet.goals.length === 0 && (
                <div className="text-xs text-neutral-500">goal 없음 — 추가 필요</div>
              )}
            </div>
          </section>

          {/* 감사 이슈 패널 */}
          <aside className="lg:col-span-1 bg-neutral-900/60 border border-amber-900/30 rounded p-4 space-y-3">
            <div className="flex justify-between items-center">
              <h4 className="text-sm text-amber-300 font-serif">
                {currentSheet.name} 이슈 ({filteredIssues.length})
              </h4>
              <button onClick={() => onPatch(currentName, filteredIssues)}
                disabled={busy || patching === currentName || filteredIssues.length === 0}
                className="text-xs px-2 py-1 bg-amber-700 hover:bg-amber-600 text-amber-50 rounded disabled:opacity-50">
                {patching === currentName ? '패치 중…' : '패치 실행'}
              </button>
            </div>

            {report === null ? (
              <div className="text-xs text-neutral-500">감사 미실행</div>
            ) : filteredIssues.length === 0 ? (
              <div className="text-xs text-green-400">이 캐릭터 이슈 없음</div>
            ) : (
              filteredByKind.map(({ kind, issues }) => {
                if (issues.length === 0) return null
                return (
                  <details key={kind} className="bg-neutral-950/60 rounded p-2 border border-amber-900/30" open>
                    <summary className="cursor-pointer text-xs text-amber-200 flex justify-between">
                      <span>{kind}</span>
                      <span className="text-neutral-400">{issues.length}건</span>
                    </summary>
                    <div className="mt-2 space-y-1">
                      {issues.map((iss, i) => (
                        <div key={i} className={`p-2 rounded text-[10px] ${sevBg(iss.severity)}`}>
                          <div className="flex justify-between mb-0.5">
                            <span className="font-bold">[{sevBadge(iss.severity)}]</span>
                            <span className="opacity-80">{iss.where}</span>
                          </div>
                          <div>{iss.reason}</div>
                        </div>
                      ))}
                    </div>
                  </details>
                )
              })
            )}
          </aside>
        </div>
      )}

      {/* 하단 액션 */}
      <div className="sticky bottom-0 bg-neutral-950/90 py-3 border-t border-amber-900/30 flex gap-2 justify-between">
        <div className="flex gap-2">
          <button
            onClick={() => onRegenerate(currentName)}
            disabled={busy || !playerNames.includes(currentName)}
            className="px-4 py-2 bg-neutral-800 hover:bg-neutral-700 text-amber-200 rounded text-sm disabled:opacity-50"
          >
            이 캐릭터 재생성
          </button>
          <button
            onClick={onRunAudit}
            disabled={busy || !allCharactersGenerated}
            className="px-4 py-2 bg-neutral-800 hover:bg-neutral-700 text-amber-200 rounded text-sm disabled:opacity-50"
          >
            {report ? '감사 재실행' : '감사 실행'}
          </button>
        </div>
        <button
          onClick={onConfirm}
          disabled={busy || !allCharactersGenerated || hasBlockingAnywhere}
          className="px-4 py-2 bg-amber-700 hover:bg-amber-600 text-amber-50 rounded text-sm font-serif disabled:opacity-50"
          title={
            !allCharactersGenerated ? '모든 캐릭터가 생성되어야 확정 가능' :
            hasBlockingAnywhere ? 'blocking 이슈 해결 후 확정 가능' : ''
          }
        >
          Download 로 확정 →
        </button>
      </div>
    </div>
  )
}

'use client'

import { useMemo, useState, useCallback } from 'react'
import type { Atom, AtomLayer, CardSkeletonEntry, PastEvent } from '@/lib/types'

export type CardsSkeletonDraft = { entries: CardSkeletonEntry[] }

export interface CardsSkeletonReviewProps {
  atoms: Atom[]
  pastEvents: PastEvent[]
  draft: CardsSkeletonDraft
  onChange: (d: CardsSkeletonDraft) => void
  onRegenerate: () => void
  onConfirm: () => void
  busy?: boolean
}

const LAYER_TARGETS: Record<AtomLayer, { min: number; max: number; label: string }> = {
  '표층': { min: 5, max: 6, label: '진입점 (atom 당 5~6)' },
  '중층': { min: 4, max: 5, label: '교차검증 (atom 당 4~5)' },
  '비밀': { min: 2, max: 2, label: '동기 진상 (직설 1 + 간접 1)' },
  '트릭': { min: 2, max: 2, label: '방법·기회 (직설 1 + 간접 1)' },
}

export function CardsSkeletonReview({
  atoms, pastEvents,
  draft, onChange,
  onRegenerate, onConfirm,
  busy = false,
}: CardsSkeletonReviewProps) {
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())

  const atomById = useMemo(() => {
    const m = new Map<string, Atom>()
    for (const a of atoms) m.set(a.id, a)
    return m
  }, [atoms])

  const coverageByAtom = useMemo(() => {
    const m = new Map<string, CardSkeletonEntry[]>()
    for (const a of atoms) m.set(a.id, [])
    for (const e of draft.entries) {
      for (const id of e.atomIds) {
        const list = m.get(id)
        if (list) list.push(e)
      }
    }
    return m
  }, [atoms, draft.entries])

  const updateEntry = useCallback((id: string, patch: Partial<CardSkeletonEntry>) => {
    onChange({ entries: draft.entries.map(e => e.id === id ? { ...e, ...patch } : e) })
  }, [draft.entries, onChange])

  const deleteEntry = useCallback((id: string) => {
    onChange({ entries: draft.entries.filter(e => e.id !== id) })
    setSelectedIds(prev => {
      const next = new Set(prev); next.delete(id); return next
    })
  }, [draft.entries, onChange])

  const addEntry = useCallback(() => {
    const newId = `ent_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`
    const newEntry: CardSkeletonEntry = {
      id: newId,
      atomIds: atoms[0] ? [atoms[0].id] : [],
      topic: '',
      anchor: '',
      layerHint: '중층',
      source: 'present',
    }
    onChange({ entries: [...draft.entries, newEntry] })
  }, [atoms, draft.entries, onChange])

  const toggleSelect = useCallback((id: string) => {
    setSelectedIds(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id); else next.add(id)
      return next
    })
  }, [])

  const clearSelection = useCallback(() => setSelectedIds(new Set()), [])

  const mergeSelected = useCallback(() => {
    if (selectedIds.size < 2) return
    const selected = draft.entries.filter(e => selectedIds.has(e.id))
    if (selected.length < 2) return
    // 첫 번째 entry 를 기준으로 atomIds 합집합 + topic 합치기
    const [head, ...rest] = selected
    const mergedAtomIds = Array.from(new Set(selected.flatMap(e => e.atomIds)))
    const mergedTopic = head.topic + ' / ' + rest.map(e => e.topic).join(' / ')
    const merged: CardSkeletonEntry = {
      ...head,
      atomIds: mergedAtomIds,
      topic: mergedTopic.slice(0, 200),
    }
    const remaining = draft.entries.filter(e => !selectedIds.has(e.id) || e.id === head.id)
    onChange({ entries: remaining.map(e => e.id === head.id ? merged : e) })
    clearSelection()
  }, [selectedIds, draft.entries, onChange, clearSelection])

  const deleteSelected = useCallback(() => {
    if (selectedIds.size === 0) return
    onChange({ entries: draft.entries.filter(e => !selectedIds.has(e.id)) })
    clearSelection()
  }, [selectedIds, draft.entries, onChange, clearSelection])

  const sortedEntries = useMemo(() => {
    // atom 첫 번째 id 기준으로 묶이도록 정렬
    return [...draft.entries].sort((a, b) => {
      const aKey = a.atomIds[0] ?? ''
      const bKey = b.atomIds[0] ?? ''
      if (aKey === bKey) return a.topic.localeCompare(b.topic)
      return aKey.localeCompare(bKey)
    })
  }, [draft.entries])

  const sourceCount = useMemo(() => {
    let present = 0, past = 0
    for (const e of draft.entries) {
      if (e.source === 'past') past++; else present++
    }
    return { present, past, total: draft.entries.length }
  }, [draft.entries])

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 text-neutral-100">
      {/* 좌측: 커버리지 매트릭스 */}
      <aside className="lg:col-span-1 space-y-3">
        <section className="bg-neutral-900/60 rounded p-3 border border-amber-900/30">
          <h4 className="text-amber-300 font-serif text-sm mb-2">커버리지 (atom × entry 수)</h4>
          <div className="text-[10px] text-neutral-400 mb-2">
            표층: 5~6 / 중층: 4~5 / 비밀·트릭: 2 권장. 빨강 = 부족, 노랑 = 초과, 초록 = 충분.
          </div>
          <div className="space-y-1 max-h-[60vh] overflow-y-auto pr-1">
            {atoms.map(a => {
              const list = coverageByAtom.get(a.id) ?? []
              const target = LAYER_TARGETS[a.layer]
              const count = list.length
              const status: 'low' | 'ok' | 'high' =
                count < target.min ? 'low' : count > target.max ? 'high' : 'ok'
              const color =
                status === 'low' ? 'text-red-300 bg-red-950/40' :
                status === 'high' ? 'text-yellow-300 bg-yellow-950/40' :
                'text-emerald-300 bg-emerald-950/30'
              return (
                <div key={a.id} className={`p-2 rounded text-xs ${color}`}>
                  <div className="flex justify-between items-start gap-2">
                    <span className="truncate">
                      <span className="opacity-70">[{a.layer}]</span> {a.kind === 'secret' ? '🔒' : '✓'} {a.slotLabel}
                    </span>
                    <span className="font-bold whitespace-nowrap">{count} / {target.min === target.max ? target.min : `${target.min}~${target.max}`}</span>
                  </div>
                  {a.owner && <div className="text-[10px] opacity-70">owner: {a.owner}</div>}
                </div>
              )
            })}
          </div>
        </section>
        <section className="bg-neutral-900/60 rounded p-3 border border-amber-900/30 text-xs space-y-1">
          <div className="text-amber-300 font-serif text-sm mb-1">분포</div>
          <div>전체: <span className="text-amber-200 font-bold">{sourceCount.total}</span></div>
          <div>당일(present): <span className="text-amber-200 font-bold">{sourceCount.present}</span> ({sourceCount.total ? Math.round(sourceCount.present / sourceCount.total * 100) : 0}%)</div>
          <div>과거(past): <span className="text-amber-200 font-bold">{sourceCount.past}</span> ({sourceCount.total ? Math.round(sourceCount.past / sourceCount.total * 100) : 0}%) <span className="text-neutral-500">권장 30~40%</span></div>
        </section>
      </aside>

      {/* 우측: entry 리스트 + 편집 */}
      <main className="lg:col-span-2 space-y-3">
        <section className="bg-neutral-900/60 rounded p-3 border border-amber-900/30">
          <div className="flex justify-between items-center mb-2 flex-wrap gap-2">
            <h4 className="text-amber-300 font-serif text-sm">Entry 목록 ({draft.entries.length})</h4>
            <div className="flex gap-1 text-xs">
              <button onClick={addEntry}
                className="px-2 py-1 bg-amber-900/40 rounded text-amber-200 hover:bg-amber-900/60">+ entry</button>
              <button onClick={mergeSelected} disabled={selectedIds.size < 2}
                className="px-2 py-1 bg-blue-900/40 rounded text-blue-200 hover:bg-blue-900/60 disabled:opacity-30">
                선택 병합 ({selectedIds.size})
              </button>
              <button onClick={deleteSelected} disabled={selectedIds.size === 0}
                className="px-2 py-1 bg-red-900/40 rounded text-red-200 hover:bg-red-900/60 disabled:opacity-30">
                선택 삭제 ({selectedIds.size})
              </button>
              {selectedIds.size > 0 && (
                <button onClick={clearSelection}
                  className="px-2 py-1 bg-neutral-800 rounded text-neutral-300 hover:bg-neutral-700">
                  해제
                </button>
              )}
            </div>
          </div>

          <div className="space-y-2 max-h-[70vh] overflow-y-auto pr-1">
            {sortedEntries.map(e => {
              const selected = selectedIds.has(e.id)
              return (
                <div key={e.id}
                  className={`p-2 rounded border-l-4 ${selected ? 'bg-amber-900/30 border-amber-400' : 'bg-neutral-950/70 border-transparent'}`}>
                  <div className="flex items-start gap-2">
                    <input type="checkbox" checked={selected}
                      onChange={() => toggleSelect(e.id)}
                      className="mt-1 accent-amber-500" />
                    <div className="flex-1 space-y-1">
                      <input value={e.topic}
                        onChange={ev => updateEntry(e.id, { topic: ev.target.value })}
                        placeholder="topic — 단서 내용 요지 1줄"
                        className="w-full p-1 rounded bg-neutral-900 border border-amber-900/40 text-xs text-amber-100" />
                      <input value={e.anchor}
                        onChange={ev => updateEntry(e.id, { anchor: ev.target.value })}
                        placeholder="anchor — 발견 위치/시점 1줄"
                        className="w-full p-1 rounded bg-neutral-900 border border-amber-900/40 text-xs text-neutral-200" />
                      <div className="grid grid-cols-12 gap-1 items-center">
                        <select multiple value={e.atomIds}
                          onChange={ev => {
                            const opts = Array.from(ev.target.selectedOptions).map(o => o.value)
                            updateEntry(e.id, { atomIds: opts })
                          }}
                          className="col-span-6 p-1 rounded bg-neutral-900 border border-amber-900/40 text-[10px] text-neutral-200 min-h-[40px]">
                          {atoms.map(a => (
                            <option key={a.id} value={a.id}>
                              [{a.layer}] {a.kind === 'secret' ? '🔒' : '✓'} {a.slotLabel}
                            </option>
                          ))}
                        </select>
                        <select value={e.layerHint ?? ''}
                          onChange={ev => updateEntry(e.id, { layerHint: ev.target.value === '' ? undefined : ev.target.value as AtomLayer })}
                          className="col-span-2 p-1 rounded bg-neutral-900 border border-amber-900/40 text-[10px]">
                          <option value="">(no hint)</option>
                          <option value="표층">표층</option>
                          <option value="중층">중층</option>
                          <option value="비밀">비밀</option>
                          <option value="트릭">트릭</option>
                        </select>
                        <select value={e.source}
                          onChange={ev => updateEntry(e.id, { source: ev.target.value as 'present' | 'past' })}
                          className="col-span-2 p-1 rounded bg-neutral-900 border border-amber-900/40 text-[10px]">
                          <option value="present">present</option>
                          <option value="past">past</option>
                        </select>
                        {e.source === 'past' ? (
                          <select value={e.pastEventId ?? ''}
                            onChange={ev => updateEntry(e.id, { pastEventId: ev.target.value === '' ? undefined : ev.target.value })}
                            className="col-span-2 p-1 rounded bg-neutral-900 border border-amber-900/40 text-[10px]">
                            <option value="">(?)</option>
                            {pastEvents.map(p => <option key={p.id} value={p.id}>{p.id}</option>)}
                          </select>
                        ) : <div className="col-span-1" />}
                        <button onClick={() => deleteEntry(e.id)}
                          className={`${e.source === 'past' ? 'col-span-2' : 'col-span-1'} text-[10px] text-red-400 hover:text-red-300 p-1`}>✕</button>
                      </div>
                      <div className="text-[10px] text-neutral-500">
                        atoms: {e.atomIds.map(id => atomById.get(id)?.slotLabel ?? id).join(' · ') || '(미지정)'}
                      </div>
                    </div>
                  </div>
                </div>
              )
            })}
            {sortedEntries.length === 0 && (
              <div className="text-xs text-neutral-500 p-2">entry 없음 — 초안 재생성하거나 직접 추가하세요.</div>
            )}
          </div>
        </section>
      </main>

      {/* 하단 액션 바 */}
      <div className="lg:col-span-3 sticky bottom-0 z-10 bg-neutral-950/90 py-3 flex gap-2 justify-end border-t border-amber-900/30">
        <button onClick={onRegenerate} disabled={busy}
          className="px-4 py-2 rounded bg-neutral-800 hover:bg-neutral-700 text-amber-200 text-sm disabled:opacity-50">
          Skeleton 재생성
        </button>
        <button onClick={onConfirm} disabled={busy || draft.entries.length === 0}
          className="px-4 py-2 rounded bg-amber-700 hover:bg-amber-600 text-amber-50 text-sm disabled:opacity-50">
          Skeleton 확정 → 카드 본문 생성
        </button>
      </div>
    </div>
  )
}

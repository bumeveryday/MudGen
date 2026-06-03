'use client'

import { useState } from 'react'
import type { Graph, Atom, NpcCharacter, Inference } from '@/lib/types'
import { checkInferenceCycle, checkInferenceWellFormed } from '@/lib/graph/metrics'

export type GraphDraft = Omit<Graph, 'id' | 'hash' | 'createdAt' | 'hookHash'>

export function GraphReview({
  draft, onChange, onConfirm, onRegenerate, busy,
}: {
  draft: GraphDraft
  onChange: (d: GraphDraft) => void
  onConfirm: () => void
  onRegenerate: () => void
  busy?: boolean
}) {
  const [jsonCopied, setJsonCopied] = useState(false)

  async function copyJson() {
    try {
      await navigator.clipboard.writeText(JSON.stringify(draft, null, 2))
      setJsonCopied(true)
      setTimeout(() => setJsonCopied(false), 1500)
    } catch {
      setJsonCopied(false)
    }
  }
  function updateAtom(i: number, patch: Partial<Atom>) {
    const atoms = draft.atoms.map((a, idx) => idx === i ? { ...a, ...patch } : a)
    onChange({ ...draft, atoms })
  }
  function deleteAtom(i: number) {
    onChange({ ...draft, atoms: draft.atoms.filter((_, idx) => idx !== i) })
  }
  function addAtom() {
    const newAtom: Atom = {
      id: `atom_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      kind: 'truth',
      status: 'fact',
      slotLabel: '새 atom',
      fact: '',
      origin: 'author',
      layer: '중층',
    }
    onChange({ ...draft, atoms: [...draft.atoms, newAtom] })
  }
  function updateNpc(i: number, patch: Partial<NpcCharacter>) {
    const npcs = draft.npcs.map((n, idx) => idx === i ? { ...n, ...patch } : n)
    onChange({ ...draft, npcs })
  }
  function deleteNpc(i: number) {
    onChange({ ...draft, npcs: draft.npcs.filter((_, idx) => idx !== i) })
  }
  function addNpc() {
    onChange({ ...draft, npcs: [...draft.npcs, { name: '', role: '', description: '', knowledge: '' }] })
  }
  function updatePlayer(i: number, name: string) {
    const playerNames = draft.playerNames.map((n, idx) => idx === i ? name : n)
    onChange({ ...draft, playerNames })
  }

  // ── 추론 엣지 (F∧F→D) ──
  const inferences = draft.inferences ?? []
  const infViolations = [
    ...checkInferenceCycle(inferences),
    ...checkInferenceWellFormed(draft.atoms, inferences),
  ]
  const atomLabel = (id: string) => draft.atoms.find(a => a.id === id)?.slotLabel ?? id
  function setInferences(next: Inference[]) { onChange({ ...draft, inferences: next }) }
  function addInference() {
    setInferences([...inferences, {
      id: `inf_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      conclusion: draft.atoms[0]?.id ?? '',
      inputs: [], gate: 'and', basis: '',
    }])
  }
  function updateInference(id: string, patch: Partial<Inference>) {
    setInferences(inferences.map(inf => inf.id === id ? { ...inf, ...patch } : inf))
  }
  function deleteInference(id: string) {
    setInferences(inferences.filter(inf => inf.id !== id))
  }

  const truths = draft.atoms.filter(a => a.kind === 'truth')
  const secretsByOwner = draft.playerNames.map(p => ({
    owner: p,
    secrets: draft.atoms.filter(a => a.kind === 'secret' && a.owner === p),
  }))
  const layerCounts = draft.atoms.reduce(
    (acc, a) => { acc[a.layer] = (acc[a.layer] ?? 0) + 1; return acc },
    {} as Record<Atom['layer'], number>,
  )
  const totalAtoms = draft.atoms.length
  const pct = (n: number) => totalAtoms === 0 ? 0 : Math.round((n / totalAtoms) * 100)

  return (
    <div className="space-y-6">
      {/* 시놉시스 / 차단 / 피해자 / 범인 */}
      <section className="bg-neutral-900/60 rounded p-4 border border-amber-900/30 space-y-3">
        <h3 className="text-amber-300 font-serif">사건 골자</h3>
        <div>
          <label className="text-xs text-amber-200">시놉시스 (게임 시작 낭독문)</label>
          <textarea value={draft.synopsis} onChange={e => onChange({ ...draft, synopsis: e.target.value })}
            className="w-full min-h-[60px] p-2 mt-1 rounded bg-neutral-950 border border-amber-900/40 text-neutral-100 text-sm" />
        </div>
        <div>
          <label className="text-xs text-amber-200">차단 사유 (경찰 없이 자체 조사하는 이유)</label>
          <textarea value={draft.containment} onChange={e => onChange({ ...draft, containment: e.target.value })}
            className="w-full min-h-[60px] p-2 mt-1 rounded bg-neutral-950 border border-amber-900/40 text-neutral-100 text-sm" />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="text-xs text-amber-200">피해자 이름 / 직업</label>
            <input value={draft.victim.name} onChange={e => onChange({ ...draft, victim: { ...draft.victim, name: e.target.value } })}
              className="w-full p-2 mt-1 rounded bg-neutral-950 border border-amber-900/40 text-neutral-100 text-sm" />
            <input value={draft.victim.job} onChange={e => onChange({ ...draft, victim: { ...draft.victim, job: e.target.value } })}
              className="w-full p-2 mt-1 rounded bg-neutral-950 border border-amber-900/40 text-neutral-100 text-sm" placeholder="직업" />
          </div>
          <div>
            <label className="text-xs text-amber-200">피해자 소개</label>
            <textarea value={draft.victim.description} onChange={e => onChange({ ...draft, victim: { ...draft.victim, description: e.target.value } })}
              className="w-full min-h-[74px] p-2 mt-1 rounded bg-neutral-950 border border-amber-900/40 text-neutral-100 text-sm" />
          </div>
        </div>
        <div>
          <label className="text-xs text-amber-200">범인 (용의자 중 선택)</label>
          <select value={draft.murderer} onChange={e => onChange({ ...draft, murderer: e.target.value })}
            className="w-full p-2 mt-1 rounded bg-neutral-950 border border-amber-900/40 text-neutral-100 text-sm">
            {draft.playerNames.map(p => <option key={p} value={p}>{p}</option>)}
          </select>
        </div>
      </section>

      {/* 작가 통합 메모 — 재생성 가드 */}
      <section className="bg-neutral-900/60 rounded p-4 border border-amber-900/30 space-y-3">
        <h3 className="text-amber-300 font-serif">작가 통합 메모 <span className="text-xs text-neutral-500 ml-2">(재생성 가드 — atom 으로 분해되기 전 통합 의도)</span></h3>
        <div>
          <label className="text-xs text-amber-200">핵심 트릭 요약</label>
          <textarea value={draft.trickSketch ?? ''} onChange={e => onChange({ ...draft, trickSketch: e.target.value || undefined })}
            className="w-full min-h-[100px] p-2 mt-1 rounded bg-neutral-950 border border-amber-900/40 text-neutral-100 text-sm leading-relaxed"
            placeholder="살인 트릭 — 메커니즘·트리거·검증 흔적. 자유 서술 (메모는 hash 에서 제외되어 cards stale 트리거 안 함)." />
        </div>
        <div>
          <label className="text-xs text-amber-200">관계 압력 요약</label>
          <textarea value={draft.keyRelations ?? ''} onChange={e => onChange({ ...draft, keyRelations: e.target.value || undefined })}
            className="w-full min-h-[80px] p-2 mt-1 rounded bg-neutral-950 border border-amber-900/40 text-neutral-100 text-sm leading-relaxed"
            placeholder="누가 누구에게 무엇을 숨기는가. 인물 간 압력선·부채·약점 등 자유롭게." />
        </div>
      </section>

      {/* 용의자 */}
      <section className="bg-neutral-900/60 rounded p-4 border border-amber-900/30 space-y-2">
        <h3 className="text-amber-300 font-serif">용의자 (플레이어 캐릭터 {draft.playerNames.length}명)</h3>
        {draft.playerNames.map((p, i) => (
          <input key={i} value={p} onChange={e => updatePlayer(i, e.target.value)}
            className="w-full p-2 rounded bg-neutral-950 border border-amber-900/40 text-neutral-100 text-sm" />
        ))}
      </section>

      {/* Truth atoms */}
      <section className="bg-neutral-900/60 rounded p-4 border border-amber-900/30 space-y-2">
        <div className="flex justify-between items-center">
          <h3 className="text-amber-300 font-serif">진상 Atom (truth) — {truths.length}개</h3>
          <button onClick={addAtom} className="text-xs px-2 py-1 bg-amber-900/40 rounded">+ truth atom</button>
        </div>
        <div className="flex gap-3 text-xs text-neutral-400 flex-wrap">
          <span>layer 분포 (전체 {totalAtoms}):</span>
          <span className={pct(layerCounts['표층'] ?? 0) >= 30 && pct(layerCounts['표층'] ?? 0) <= 40 ? 'text-emerald-300' : 'text-amber-300'}>
            표층 {layerCounts['표층'] ?? 0} ({pct(layerCounts['표층'] ?? 0)}%, 권장 30~40)
          </span>
          <span className={pct(layerCounts['중층'] ?? 0) >= 40 && pct(layerCounts['중층'] ?? 0) <= 50 ? 'text-emerald-300' : 'text-amber-300'}>
            중층 {layerCounts['중층'] ?? 0} ({pct(layerCounts['중층'] ?? 0)}%, 권장 40~50)
          </span>
          <span className={(layerCounts['비밀'] ?? 0) >= 1 && (layerCounts['비밀'] ?? 0) <= 3 ? 'text-emerald-300' : 'text-amber-300'}>
            비밀 {layerCounts['비밀'] ?? 0} (권장 1~3)
          </span>
          <span className={(layerCounts['트릭'] ?? 0) >= 1 && (layerCounts['트릭'] ?? 0) <= 3 ? 'text-emerald-300' : 'text-amber-300'}>
            트릭 {layerCounts['트릭'] ?? 0} (권장 1~3)
          </span>
        </div>
        {truths.map(a => {
          const idx = draft.atoms.indexOf(a)
          return (
            <AtomRow key={a.id} atom={a}
              onPatch={p => updateAtom(idx, p)}
              onDelete={() => deleteAtom(idx)}
              ownerOptions={draft.playerNames}
            />
          )
        })}
      </section>

      {/* Secret atoms */}
      <section className="bg-neutral-900/60 rounded p-4 border border-amber-900/30 space-y-3">
        <h3 className="text-amber-300 font-serif">비밀 Atom (secret) — 캐릭터별</h3>
        {secretsByOwner.map(({ owner, secrets }) => (
          <div key={owner} className="border-l-2 border-amber-900/50 pl-3">
            <div className="text-sm text-amber-200 mb-1">{owner}{owner === draft.murderer ? ' ★범인★' : ''}</div>
            {secrets.map(a => {
              const idx = draft.atoms.indexOf(a)
              return (
                <AtomRow key={a.id} atom={a}
                  onPatch={p => updateAtom(idx, p)}
                  onDelete={() => deleteAtom(idx)}
                  ownerOptions={draft.playerNames}
                />
              )
            })}
            {secrets.length === 0 && <div className="text-xs text-neutral-500">비밀 없음</div>}
          </div>
        ))}
        <button onClick={() => {
          const owner = draft.playerNames[0]
          onChange({
            ...draft,
            atoms: [...draft.atoms, {
              id: `atom_${Date.now().toString(36)}`,
              kind: 'secret', status: 'fact', owner,
              slotLabel: `${owner}의 새 비밀`, fact: '', origin: 'author',
              layer: '중층',
            }],
          })
        }} className="text-xs px-2 py-1 bg-amber-900/40 rounded">+ secret atom</button>
      </section>

      {/* 추론 엣지 (F∧F→D) */}
      <section className="bg-neutral-900/60 rounded p-4 border border-amber-900/30 space-y-3">
        <div className="flex justify-between items-center">
          <h3 className="text-amber-300 font-serif">추론 엣지 (F∧F→D) — {inferences.length}개
            <span className="text-xs text-neutral-500 ml-2">입력 atom 들이 결론 atom 을 강제</span>
          </h3>
          <button onClick={addInference} disabled={draft.atoms.length === 0}
            className="text-xs px-2 py-1 bg-amber-900/40 rounded disabled:opacity-40">+ 추론</button>
        </div>

        {inferences.length > 0 && (
          infViolations.length === 0
            ? <div className="text-xs text-emerald-300">✓ 추론 정합 (순환·dangling 없음)</div>
            : <ul className="text-xs text-red-400 space-y-0.5">
                {infViolations.map((v, i) => <li key={i}>⚠ {v.detail}</li>)}
              </ul>
        )}

        {inferences.map(inf => (
          <div key={inf.id} className="border-l-2 border-amber-900/50 pl-3 py-1 space-y-1">
            <div className="flex gap-2 items-center flex-wrap">
              <div className="flex gap-1 items-center flex-wrap">
                {inf.inputs.map(inId => (
                  <span key={inId} className="text-xs bg-neutral-800 rounded px-1.5 py-0.5 text-neutral-200">
                    {atomLabel(inId)}
                    <button onClick={() => updateInference(inf.id, { inputs: inf.inputs.filter(x => x !== inId) })}
                      className="ml-1 text-red-400">✕</button>
                  </span>
                ))}
                <select value="" onChange={e => { if (e.target.value) updateInference(inf.id, { inputs: [...inf.inputs, e.target.value] }) }}
                  className="text-xs p-0.5 rounded bg-neutral-950 border border-amber-900/40">
                  <option value="">+ input</option>
                  {draft.atoms.filter(a => !inf.inputs.includes(a.id) && a.id !== inf.conclusion)
                    .map(a => <option key={a.id} value={a.id}>{a.slotLabel}</option>)}
                </select>
              </div>
              <select value={inf.gate} onChange={e => updateInference(inf.id, { gate: e.target.value as Inference['gate'] })}
                className="text-xs p-0.5 rounded bg-neutral-950 border border-amber-900/40">
                <option value="and">∧ AND</option>
                <option value="or">∨ OR</option>
              </select>
              <span className="text-amber-400 text-xs">→</span>
              <select value={inf.conclusion} onChange={e => updateInference(inf.id, { conclusion: e.target.value })}
                className="text-xs p-0.5 rounded bg-neutral-950 border border-amber-900/40 text-amber-200">
                {draft.atoms.map(a => <option key={a.id} value={a.id}>{a.slotLabel}</option>)}
              </select>
              <button onClick={() => deleteInference(inf.id)} className="text-xs text-red-400 ml-auto">삭제</button>
            </div>
            <input value={inf.basis} onChange={e => updateInference(inf.id, { basis: e.target.value })}
              className="w-full p-1 rounded bg-neutral-950 border border-amber-900/40 text-xs"
              placeholder="basis — 왜 이 input 들이 결론을 강제하나 (작가 메모, 의미 판단은 작가 소유)" />
          </div>
        ))}
        {inferences.length === 0 && (
          <div className="text-xs text-neutral-500">추론 엣지 없음 — 평평한 사실 더미. <b>+ 추론</b> 으로 의존성을 엮으세요.</div>
        )}
      </section>

      {/* NPCs */}
      <section className="bg-neutral-900/60 rounded p-4 border border-amber-900/30 space-y-2">
        <div className="flex justify-between items-center">
          <h3 className="text-amber-300 font-serif">NPC — {draft.npcs.length}명</h3>
          <button onClick={addNpc} className="text-xs px-2 py-1 bg-amber-900/40 rounded">+ NPC</button>
        </div>
        {draft.npcs.map((n, i) => (
          <div key={i} className="grid grid-cols-5 gap-2 items-start">
            <input value={n.name} onChange={e => updateNpc(i, { name: e.target.value })}
              className="p-1 rounded bg-neutral-950 border border-amber-900/40 text-sm" placeholder="이름" />
            <input value={n.role} onChange={e => updateNpc(i, { role: e.target.value })}
              className="p-1 rounded bg-neutral-950 border border-amber-900/40 text-sm" placeholder="역할" />
            <input value={n.description} onChange={e => updateNpc(i, { description: e.target.value })}
              className="p-1 rounded bg-neutral-950 border border-amber-900/40 text-sm col-span-2" placeholder="설명" />
            <button onClick={() => deleteNpc(i)} className="text-xs text-red-400">삭제</button>
          </div>
        ))}
      </section>

      <div className="flex gap-2 sticky bottom-0 bg-neutral-950/90 py-3 flex-wrap">
        <button onClick={copyJson}
          className="px-4 py-2 rounded bg-neutral-800 hover:bg-neutral-700 text-emerald-300 text-sm">
          {jsonCopied ? '✓ JSON 복사됨' : 'JSON 전체 복사'}
        </button>
        <button onClick={onRegenerate} disabled={busy}
          className="px-4 py-2 rounded bg-neutral-800 hover:bg-neutral-700 text-amber-200 text-sm">
          초안 재생성
        </button>
        <button onClick={onConfirm} disabled={busy}
          className="px-4 py-2 rounded bg-amber-700 hover:bg-amber-600 text-amber-50 text-sm">
          Graph 확정 → Cards
        </button>
      </div>
    </div>
  )
}

function AtomRow({
  atom, onPatch, onDelete, ownerOptions,
}: {
  atom: Atom
  onPatch: (p: Partial<Atom>) => void
  onDelete: () => void
  ownerOptions: string[]
}) {
  return (
    <div className="grid grid-cols-12 gap-2 items-start py-1">
      <input value={atom.slotLabel} onChange={e => onPatch({ slotLabel: e.target.value })}
        className="col-span-3 p-1 rounded bg-neutral-950 border border-amber-900/40 text-xs" placeholder="slotLabel" />
      <textarea value={atom.fact ?? ''} onChange={e => onPatch({ fact: e.target.value })}
        className={`${atom.kind === 'secret' ? 'col-span-5' : 'col-span-6'} p-1 rounded bg-neutral-950 border border-amber-900/40 text-xs min-h-[28px]`} placeholder="fact (사실 골자)" />
      <select value={atom.layer} onChange={e => onPatch({ layer: e.target.value as Atom['layer'] })}
        className="col-span-2 p-1 rounded bg-neutral-950 border border-amber-900/40 text-xs"
        title="표층: 진입점 (3+단서) / 중층: 교차검증 (2~3) / 비밀: 동기 진상 / 트릭: 방법·기회 (직설1+간접1)">
        <option value="표층">표층</option>
        <option value="중층">중층</option>
        <option value="비밀">비밀</option>
        <option value="트릭">트릭</option>
      </select>
      {atom.kind === 'secret' && (
        <select value={atom.owner ?? ''} onChange={e => onPatch({ owner: e.target.value })}
          className="col-span-1 p-1 rounded bg-neutral-950 border border-amber-900/40 text-xs">
          {ownerOptions.map(o => <option key={o}>{o}</option>)}
        </select>
      )}
      <button onClick={onDelete} className="col-span-1 text-xs text-red-400">✕</button>
    </div>
  )
}

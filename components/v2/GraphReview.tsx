'use client'

import type { Graph, Atom, NpcCharacter } from '@/lib/types'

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

  const truths = draft.atoms.filter(a => a.kind === 'truth')
  const secretsByOwner = draft.playerNames.map(p => ({
    owner: p,
    secrets: draft.atoms.filter(a => a.kind === 'secret' && a.owner === p),
  }))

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
            }],
          })
        }} className="text-xs px-2 py-1 bg-amber-900/40 rounded">+ secret atom</button>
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

      <div className="flex gap-2 sticky bottom-0 bg-neutral-950/90 py-3">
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
        className="col-span-7 p-1 rounded bg-neutral-950 border border-amber-900/40 text-xs min-h-[28px]" placeholder="fact (사실 골자)" />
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

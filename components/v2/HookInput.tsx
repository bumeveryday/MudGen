'use client'

import { useState } from 'react'
import type { Hook, Genre, Mood, PlayerCount, Priority } from '@/lib/types'

export type HookFormValues = Omit<Hook, 'id' | 'hash' | 'createdAt'>

export function HookInput({
  initial, onSubmit, busy,
}: {
  initial?: Partial<HookFormValues>
  onSubmit: (v: HookFormValues) => void
  busy?: boolean
}) {
  const [prose, setProse] = useState(initial?.prose ?? '')
  const [setting, setSetting] = useState(initial?.setting ?? '')
  const [genre, setGenre] = useState<Genre>(initial?.genre ?? 'modern')
  const [mood, setMood] = useState<Mood>(initial?.mood ?? 'serious')
  const [playerCount, setPlayerCount] = useState<PlayerCount>(initial?.playerCount ?? 5)
  const [priority, setPriority] = useState<Priority>(initial?.priority ?? 'balanced')
  const [trickSketch, setTrickSketch] = useState(initial?.trickSketch ?? '')
  const [keyRelations, setKeyRelations] = useState(initial?.keyRelations ?? '')

  const valid = prose.trim().length > 20 && setting.trim().length > 0

  function submit() {
    if (!valid) return
    onSubmit({
      prose: prose.trim(),
      setting: setting.trim(),
      genre, mood, playerCount, priority,
      trickSketch: trickSketch.trim() || undefined,
      keyRelations: keyRelations.trim() || undefined,
    })
  }

  return (
    <div className="space-y-4">
      <div>
        <label className="block text-sm text-amber-200 mb-1">산문 치료서 (핵심 Hook — 트릭·장면·관계)</label>
        <textarea
          value={prose}
          onChange={e => setProse(e.target.value)}
          className="w-full min-h-[180px] p-3 rounded bg-neutral-900 border border-amber-900/40 text-neutral-100 font-serif text-sm"
          placeholder={`예) 1925년 겨울, 한적한 산장에 모인 여섯 명. 눈보라로 고립된 첫날 밤, 가장 먼저 잠자리에 들었던 작곡가가 다음 날 아침 피아노 앞에서 시체로 발견된다. 악보 선반엔 누군가 지운 흔적…`}
        />
        <p className="text-xs text-neutral-500 mt-1">※ 20자 이상. 트릭·이미지·관계 압력을 자유롭게 서술.</p>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="block text-sm text-amber-200 mb-1">시대·장소</label>
          <input value={setting} onChange={e => setSetting(e.target.value)}
            className="w-full p-2 rounded bg-neutral-900 border border-amber-900/40 text-neutral-100"
            placeholder="예) 1925년 겨울, 알프스 산장" />
        </div>
        <div>
          <label className="block text-sm text-amber-200 mb-1">인원(용의자 수)</label>
          <select value={playerCount} onChange={e => setPlayerCount(Number(e.target.value) as PlayerCount)}
            className="w-full p-2 rounded bg-neutral-900 border border-amber-900/40 text-neutral-100">
            <option value={4}>4명</option>
            <option value={5}>5명</option>
            <option value={6}>6명</option>
          </select>
        </div>
        <div>
          <label className="block text-sm text-amber-200 mb-1">장르</label>
          <select value={genre} onChange={e => setGenre(e.target.value as Genre)}
            className="w-full p-2 rounded bg-neutral-900 border border-amber-900/40 text-neutral-100">
            <option value="modern">현대</option>
            <option value="fantasy">판타지/비현대</option>
          </select>
        </div>
        <div>
          <label className="block text-sm text-amber-200 mb-1">톤</label>
          <select value={mood} onChange={e => setMood(e.target.value as Mood)}
            className="w-full p-2 rounded bg-neutral-900 border border-amber-900/40 text-neutral-100">
            <option value="comic">코믹</option>
            <option value="serious">진지</option>
            <option value="dark">다크</option>
          </select>
        </div>
        <div className="col-span-2">
          <label className="block text-sm text-amber-200 mb-1">우선순위</label>
          <select value={priority} onChange={e => setPriority(e.target.value as Priority)}
            className="w-full p-2 rounded bg-neutral-900 border border-amber-900/40 text-neutral-100">
            <option value="deduction">추리 중심</option>
            <option value="roleplay">롤플레이 중심</option>
            <option value="balanced">균형</option>
          </select>
        </div>
      </div>

      <details className="bg-neutral-900/60 rounded p-3 border border-amber-900/30">
        <summary className="cursor-pointer text-sm text-amber-300">선택 입력 (트릭 / 관계 요약)</summary>
        <div className="space-y-3 mt-3">
          <textarea value={trickSketch} onChange={e => setTrickSketch(e.target.value)}
            className="w-full min-h-[60px] p-2 rounded bg-neutral-900 border border-amber-900/40 text-neutral-100 text-sm"
            placeholder="핵심 트릭 요약 — 이게 있으면 작가가 고정." />
          <textarea value={keyRelations} onChange={e => setKeyRelations(e.target.value)}
            className="w-full min-h-[60px] p-2 rounded bg-neutral-900 border border-amber-900/40 text-neutral-100 text-sm"
            placeholder="관계 압력 요약 — 누가 누구에게 무엇을 숨기는가." />
        </div>
      </details>

      <button
        onClick={submit}
        disabled={!valid || busy}
        className="px-4 py-2 rounded bg-amber-700 hover:bg-amber-600 disabled:bg-neutral-800 disabled:text-neutral-500 text-amber-50"
      >
        {busy ? '생성 중…' : 'Graph 초안 생성 →'}
      </button>
    </div>
  )
}

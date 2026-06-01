'use client'

import { useState } from 'react'
import type { ScenarioProject, Graph, Cards, Characters } from '@/lib/types'
import type { Layer } from '@/lib/projectStore'

export interface ProjectVersionPanelProps {
  project: ScenarioProject | null
  loading?: boolean
  onSetActive: (layer: Layer, versionId: string) => Promise<void> | void
  onUpdateNote: (layer: Layer, versionId: string, note: string) => Promise<void> | void
  onPick: (id: string) => void  // 작업장으로 불러오기
}

interface VersionLike {
  id: string
  hash: string
  createdAt: string
  note?: string
}

function formatDate(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  const hh = String(d.getHours()).padStart(2, '0')
  const mm = String(d.getMinutes()).padStart(2, '0')
  return `${m}/${day} ${hh}:${mm}`
}

export function ProjectVersionPanel({
  project, loading, onSetActive, onUpdateNote, onPick,
}: ProjectVersionPanelProps) {
  if (loading) {
    return <div className="p-6 text-sm text-neutral-500">불러오는 중…</div>
  }
  if (!project) {
    return (
      <div className="p-6 text-sm text-neutral-500 flex items-center justify-center h-full">
        좌측에서 프로젝트를 선택하세요
      </div>
    )
  }

  const graphs: (Graph & VersionLike)[] = [...project.graphHistory].reverse()
  const cards: (Cards & VersionLike)[] = [...project.cardsHistory].reverse()
  const chars: (Characters & VersionLike)[] = [...project.charactersHistory].reverse()

  return (
    <div className="flex flex-col h-full min-h-0">
      <div className="px-4 py-3 border-b border-amber-900/30 flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="text-amber-200 font-serif text-base truncate">{project.title}</div>
          <div className="text-[11px] text-neutral-500 mt-0.5 flex items-center gap-2 flex-wrap">
            <span>hook#{project.hook.hash.slice(0, 6)}</span>
            <span className="text-neutral-700">·</span>
            <span className="truncate">{project.hook.setting} / {project.hook.genre} / {project.hook.mood}</span>
          </div>
          {project.hook.prose && (
            <div className="text-[11px] text-neutral-400 mt-1 line-clamp-2">
              &ldquo;{project.hook.prose}&rdquo;
            </div>
          )}
        </div>
        <button
          onClick={() => onPick(project.id)}
          className="shrink-0 px-3 py-1.5 bg-amber-700 hover:bg-amber-600 text-amber-50 rounded text-sm font-serif"
        >
          작업장으로 불러오기 →
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-3 grid grid-cols-3 gap-3">
        <Column
          title="Graph"
          versions={graphs}
          activeId={project.activeGraphId}
          empty="아직 Graph 초안 없음"
          onSetActive={v => onSetActive('graph', v)}
          onUpdateNote={(v, n) => onUpdateNote('graph', v, n)}
        />
        <Column
          title="Cards"
          versions={cards}
          activeId={project.activeCardsId}
          empty="아직 Cards 초안 없음"
          onSetActive={v => onSetActive('cards', v)}
          onUpdateNote={(v, n) => onUpdateNote('cards', v, n)}
        />
        <Column
          title="Characters"
          versions={chars}
          activeId={project.activeCharactersId}
          empty="아직 Characters 없음"
          onSetActive={v => onSetActive('characters', v)}
          onUpdateNote={(v, n) => onUpdateNote('characters', v, n)}
        />
      </div>
    </div>
  )
}

function Column({
  title, versions, activeId, empty, onSetActive, onUpdateNote,
}: {
  title: string
  versions: VersionLike[]
  activeId: string | null
  empty: string
  onSetActive: (id: string) => Promise<void> | void
  onUpdateNote: (id: string, note: string) => Promise<void> | void
}) {
  return (
    <div className="flex flex-col min-h-0">
      <div className="text-amber-300 font-serif text-sm mb-2 px-1">{title}</div>
      {versions.length === 0 ? (
        <div className="text-[11px] text-neutral-600 italic px-1 py-2">{empty}</div>
      ) : (
        <ul className="space-y-2">
          {versions.map((v, idx) => (
            <VersionCard
              key={v.id}
              version={v}
              indexFromNewest={idx}
              isActive={v.id === activeId}
              onSetActive={() => onSetActive(v.id)}
              onUpdateNote={n => onUpdateNote(v.id, n)}
            />
          ))}
        </ul>
      )}
    </div>
  )
}

function VersionCard({
  version, indexFromNewest, isActive, onSetActive, onUpdateNote,
}: {
  version: VersionLike
  indexFromNewest: number
  isActive: boolean
  onSetActive: () => Promise<void> | void
  onUpdateNote: (note: string) => Promise<void> | void
}) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(version.note ?? '')
  const [saving, setSaving] = useState(false)

  function startEdit() {
    setDraft(version.note ?? '')
    setEditing(true)
  }

  async function save() {
    setSaving(true)
    try {
      await onUpdateNote(draft)
      setEditing(false)
    } finally {
      setSaving(false)
    }
  }

  const label = indexFromNewest === 0 ? '최신' : `-${indexFromNewest}`

  return (
    <li className={[
      'rounded border p-2 text-xs transition',
      isActive
        ? 'border-amber-500/70 bg-amber-900/20'
        : 'border-neutral-800 bg-neutral-900/40 hover:border-amber-900/50',
    ].join(' ')}>
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <span className={isActive ? 'text-amber-300' : 'text-neutral-500'}>
            {isActive ? '◉' : '○'}
          </span>
          <span className="font-mono text-[10px] text-neutral-500">{label}</span>
          <span className="font-mono text-[10px] text-neutral-600">#{version.hash.slice(0, 6)}</span>
        </div>
        {!isActive && (
          <button
            onClick={onSetActive}
            className="text-[10px] px-1.5 py-0.5 bg-neutral-800 hover:bg-amber-900/40 text-amber-300 rounded"
            title="이 버전을 활성화"
          >
            활성화
          </button>
        )}
      </div>
      <div className="text-[10px] text-neutral-500 mt-1">{formatDate(version.createdAt)}</div>

      <div className="mt-1.5">
        {editing ? (
          <div className="space-y-1">
            <textarea
              value={draft}
              onChange={e => setDraft(e.target.value)}
              autoFocus
              rows={2}
              placeholder="이 버전 메모 (예: 트릭 v2, 동기 약해짐)"
              className="w-full bg-neutral-950 border border-amber-700 rounded px-1.5 py-1 text-[11px] text-neutral-100 placeholder:text-neutral-600 focus:outline-none resize-none"
            />
            <div className="flex justify-end gap-1">
              <button
                onClick={() => { setEditing(false); setDraft(version.note ?? '') }}
                disabled={saving}
                className="text-[10px] px-1.5 py-0.5 text-neutral-400 hover:text-neutral-200"
              >
                취소
              </button>
              <button
                onClick={save}
                disabled={saving}
                className="text-[10px] px-1.5 py-0.5 bg-amber-700 hover:bg-amber-600 text-amber-50 rounded disabled:opacity-50"
              >
                {saving ? '저장 중…' : '저장'}
              </button>
            </div>
          </div>
        ) : (
          <button
            onClick={startEdit}
            className="w-full text-left text-[11px] text-neutral-300 hover:text-amber-200 italic min-h-[1.2em]"
            title="클릭해서 메모 편집"
          >
            {version.note ? version.note : <span className="text-neutral-600">+ 메모 추가</span>}
          </button>
        )}
      </div>
    </li>
  )
}

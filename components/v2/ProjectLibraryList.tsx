'use client'

import { useState } from 'react'
import type { ProjectMeta } from '@/lib/types'

export interface ProjectLibraryListProps {
  projects: ProjectMeta[]
  selectedId: string | null
  onSelect: (id: string) => void
  onRename: (id: string, title: string) => Promise<void> | void
  onDelete: (id: string) => Promise<void> | void
  loading?: boolean
}

function formatDate(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  const hh = String(d.getHours()).padStart(2, '0')
  const mm = String(d.getMinutes()).padStart(2, '0')
  return `${y}-${m}-${day} ${hh}:${mm}`
}

export function ProjectLibraryList({
  projects, selectedId, onSelect, onRename, onDelete, loading,
}: ProjectLibraryListProps) {
  const [query, setQuery] = useState('')
  const [menuOpenId, setMenuOpenId] = useState<string | null>(null)
  const [renamingId, setRenamingId] = useState<string | null>(null)
  const [renameValue, setRenameValue] = useState('')

  const q = query.trim().toLowerCase()
  const filtered = q
    ? projects.filter(p => p.title.toLowerCase().includes(q) || p.id.toLowerCase().includes(q))
    : projects

  async function commitRename(id: string) {
    const v = renameValue.trim()
    if (v) await onRename(id, v)
    setRenamingId(null)
    setRenameValue('')
  }

  return (
    <div className="flex flex-col h-full min-h-0">
      <div className="p-3 border-b border-amber-900/30">
        <input
          type="text"
          value={query}
          onChange={e => setQuery(e.target.value)}
          placeholder="제목·ID 검색"
          className="w-full bg-neutral-950 border border-amber-900/40 rounded px-2 py-1 text-sm text-neutral-100 placeholder:text-neutral-600 focus:outline-none focus:border-amber-600"
        />
      </div>

      <div className="flex-1 overflow-y-auto">
        {loading && (
          <div className="p-4 text-center text-sm text-neutral-500">불러오는 중…</div>
        )}
        {!loading && filtered.length === 0 && (
          <div className="p-4 text-center text-sm text-neutral-500">
            {projects.length === 0 ? '저장된 프로젝트 없음' : '검색 결과 없음'}
          </div>
        )}
        <ul className="divide-y divide-neutral-800">
          {filtered.map(p => {
            const active = p.id === selectedId
            return (
              <li
                key={p.id}
                className={[
                  'relative px-3 py-2 cursor-pointer transition',
                  active ? 'bg-amber-900/20' : 'hover:bg-neutral-800/40',
                ].join(' ')}
                onClick={() => {
                  if (renamingId === p.id) return
                  onSelect(p.id)
                }}
              >
                <div className="flex items-start justify-between gap-2">
                  {renamingId === p.id ? (
                    <input
                      autoFocus
                      type="text"
                      value={renameValue}
                      onChange={e => setRenameValue(e.target.value)}
                      onKeyDown={e => {
                        if (e.key === 'Enter') void commitRename(p.id)
                        else if (e.key === 'Escape') { setRenamingId(null); setRenameValue('') }
                      }}
                      onBlur={() => void commitRename(p.id)}
                      onClick={e => e.stopPropagation()}
                      className="flex-1 bg-neutral-950 border border-amber-700 rounded px-1 py-0.5 text-sm text-amber-100"
                    />
                  ) : (
                    <div className={[
                      'text-sm font-serif truncate flex-1',
                      active ? 'text-amber-200' : 'text-amber-300/90',
                    ].join(' ')}>
                      {p.title}
                    </div>
                  )}
                  <button
                    onClick={e => {
                      e.stopPropagation()
                      setMenuOpenId(menuOpenId === p.id ? null : p.id)
                    }}
                    className="text-neutral-500 hover:text-amber-200 px-1 text-sm leading-none"
                    title="메뉴"
                  >
                    ⋮
                  </button>
                </div>

                <div className="mt-1 flex items-center gap-2 text-[11px] text-neutral-500">
                  <span>{formatDate(p.updatedAt)}</span>
                  <span className="text-neutral-700">·</span>
                  <Badge label="G" count={p.graphCount} />
                  <Badge label="C" count={p.cardsCount} />
                  <Badge label="Ch" count={p.charactersCount} />
                </div>

                {menuOpenId === p.id && (
                  <div
                    onClick={e => e.stopPropagation()}
                    className="absolute right-2 top-8 z-10 bg-neutral-900 border border-amber-900/40 rounded shadow-lg text-xs"
                  >
                    <button
                      className="block w-full text-left px-3 py-1.5 hover:bg-neutral-800 text-amber-200"
                      onClick={() => {
                        setRenamingId(p.id)
                        setRenameValue(p.title)
                        setMenuOpenId(null)
                      }}
                    >
                      이름 변경
                    </button>
                    <button
                      className="block w-full text-left px-3 py-1.5 hover:bg-red-900/40 text-red-300"
                      onClick={async () => {
                        if (!confirm(`"${p.title}" 프로젝트를 삭제할까요?\n(이력 전체가 사라집니다)`)) return
                        setMenuOpenId(null)
                        await onDelete(p.id)
                      }}
                    >
                      삭제
                    </button>
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      </div>
    </div>
  )
}

function Badge({ label, count }: { label: string; count: number }) {
  const muted = count === 0
  return (
    <span className={[
      'px-1.5 py-0.5 rounded font-mono text-[10px]',
      muted
        ? 'bg-neutral-800/60 text-neutral-600'
        : 'bg-amber-900/30 text-amber-300/90',
    ].join(' ')}>
      {label}{count}
    </span>
  )
}

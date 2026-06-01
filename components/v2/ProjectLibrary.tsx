'use client'

import { useEffect, useState } from 'react'
import type { ProjectMeta, ScenarioProject } from '@/lib/types'
import type { Layer } from '@/lib/projectStore'
import { ProjectLibraryList } from './ProjectLibraryList'
import { ProjectVersionPanel } from './ProjectVersionPanel'

export interface ProjectLibraryProps {
  onClose: () => void
  onPick: (id: string) => void
  initialSelectedId?: string | null
}

export function ProjectLibrary({ onClose, onPick, initialSelectedId }: ProjectLibraryProps) {
  const [projects, setProjects] = useState<ProjectMeta[]>([])
  const [listLoading, setListLoading] = useState(true)
  const [selectedId, setSelectedId] = useState<string | null>(initialSelectedId ?? null)
  const [selected, setSelected] = useState<ScenarioProject | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // 목록 초기 로드
  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const res = await fetch('/api/projects')
        if (cancelled) return
        if (!res.ok) throw new Error(`목록 조회 실패 (${res.status})`)
        const { projects } = (await res.json()) as { projects: ProjectMeta[] }
        if (cancelled) return
        setProjects(projects)
        setSelectedId(prev => {
          if (prev && projects.some(p => p.id === prev)) return prev
          return projects[0]?.id ?? null
        })
      } catch (e) {
        if (!cancelled) setError((e as Error).message)
      } finally {
        if (!cancelled) setListLoading(false)
      }
    })()
    return () => { cancelled = true }
  }, [])

  // 선택된 프로젝트 상세 로드
  useEffect(() => {
    if (!selectedId) return
    let cancelled = false
    ;(async () => {
      try {
        const res = await fetch(`/api/projects/${selectedId}`)
        if (cancelled) return
        if (!res.ok) throw new Error(`프로젝트 조회 실패 (${res.status})`)
        const { project } = (await res.json()) as { project: ScenarioProject }
        if (cancelled) return
        setSelected(project)
      } catch (e) {
        if (cancelled) return
        setError((e as Error).message)
        setSelected(null)
      } finally {
        if (!cancelled) setDetailLoading(false)
      }
    })()
    return () => { cancelled = true }
  }, [selectedId])

  function handleSelect(id: string) {
    if (id === selectedId) return
    setDetailLoading(true)
    setSelectedId(id)
  }

  // ESC 닫기
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  async function handleRename(id: string, title: string) {
    setError(null)
    try {
      const res = await fetch(`/api/projects/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ op: 'update_title', title }),
      })
      if (!res.ok) throw new Error('이름 변경 실패')
      setProjects(prev => prev.map(p => p.id === id ? { ...p, title } : p))
      if (selected?.id === id) setSelected({ ...selected, title })
    } catch (e) {
      setError((e as Error).message)
    }
  }

  async function handleDelete(id: string) {
    setError(null)
    try {
      const res = await fetch(`/api/projects/${id}`, { method: 'DELETE' })
      if (!res.ok) throw new Error('삭제 실패')
      setProjects(prev => prev.filter(p => p.id !== id))
      if (selectedId === id) {
        setSelectedId(null)
        setSelected(null)
      }
    } catch (e) {
      setError((e as Error).message)
    }
  }

  async function handleSetActive(layer: Layer, versionId: string) {
    if (!selectedId) return
    setError(null)
    try {
      const res = await fetch(`/api/projects/${selectedId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ op: 'set_active', layer, versionId }),
      })
      if (!res.ok) throw new Error('활성화 실패')
      const { project } = (await res.json()) as { project: ScenarioProject }
      setSelected(project)
    } catch (e) {
      setError((e as Error).message)
    }
  }

  async function handleUpdateNote(layer: Layer, versionId: string, note: string) {
    if (!selectedId) return
    setError(null)
    try {
      const res = await fetch(`/api/projects/${selectedId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ op: 'update_version_note', layer, versionId, note }),
      })
      if (!res.ok) throw new Error('메모 저장 실패')
      const { project } = (await res.json()) as { project: ScenarioProject }
      setSelected(project)
    } catch (e) {
      setError((e as Error).message)
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="bg-neutral-900 border border-amber-900/50 rounded-lg shadow-2xl w-full max-w-6xl h-[80vh] flex flex-col overflow-hidden"
        onClick={e => e.stopPropagation()}
      >
        <div className="px-4 py-3 border-b border-amber-900/40 flex items-center justify-between bg-neutral-900">
          <div>
            <h2 className="text-amber-200 font-serif text-lg">프로젝트 라이브러리</h2>
            <div className="text-[11px] text-neutral-500">
              저장된 시나리오를 불러오거나, 각 층의 이력 버전을 활성화·메모할 수 있습니다.
            </div>
          </div>
          <button
            onClick={onClose}
            className="text-neutral-400 hover:text-amber-200 text-xl leading-none px-2"
            title="닫기 (Esc)"
          >
            ✕
          </button>
        </div>

        {error && (
          <div className="px-4 py-2 bg-red-900/40 border-b border-red-700 text-red-200 text-xs flex justify-between">
            <span>오류: {error}</span>
            <button onClick={() => setError(null)} className="text-red-300 hover:text-red-100">✕</button>
          </div>
        )}

        <div className="flex-1 grid grid-cols-[minmax(260px,1fr)_2fr] min-h-0">
          <div className="border-r border-amber-900/30 min-h-0">
            <ProjectLibraryList
              projects={projects}
              selectedId={selectedId}
              onSelect={handleSelect}
              onRename={handleRename}
              onDelete={handleDelete}
              loading={listLoading}
            />
          </div>
          <div className="min-h-0">
            <ProjectVersionPanel
              project={selected}
              loading={detailLoading}
              onSetActive={handleSetActive}
              onUpdateNote={handleUpdateNote}
              onPick={onPick}
            />
          </div>
        </div>
      </div>
    </div>
  )
}

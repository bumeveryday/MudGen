import fs from 'fs'
import path from 'path'
import type { Graph, Cards, Characters, Hook } from '@/lib/types'
import {
  readProject,
  updateHook,
  pushGraph,
  pushCards,
  pushCharacters,
  saveSnapshot,
  setActive,
  updateVersionNote,
  computeStale,
  getActive,
  type Layer,
  type SaveSnapshotInput,
} from '@/lib/projectStore'

const PROJECTS_DIR_V2 = path.join(process.cwd(), 'data', 'projects-v2')

// GET /api/projects/[id]
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const project = readProject(id)
  if (!project) return Response.json({ error: '프로젝트 없음' }, { status: 404 })
  return Response.json({
    project,
    active: getActive(project),
    stale: computeStale(project),
  })
}

// PATCH — 층별 push / active 포인터 변경 / hook 수정
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const body = await req.json() as {
    op:
      | 'update_hook'
      | 'push_graph'
      | 'push_cards'
      | 'push_characters'
      | 'save_snapshot'
      | 'set_active'
      | 'update_version_note'
      | 'update_title'
    [k: string]: unknown
  }
  try {
    switch (body.op) {
      case 'update_hook': {
        const hookInput = body.hook as Omit<Hook, 'id' | 'hash' | 'createdAt'>
        const p = updateHook(id, hookInput)
        if (!p) return Response.json({ error: '프로젝트 없음' }, { status: 404 })
        return Response.json({ ok: true, project: p })
      }
      case 'push_graph': {
        const draft = body.graph as Omit<Graph, 'id' | 'hash' | 'createdAt' | 'hookHash'>
        const p = pushGraph(id, draft)
        if (!p) return Response.json({ error: '프로젝트 없음' }, { status: 404 })
        return Response.json({ ok: true, project: p })
      }
      case 'push_cards': {
        const draft = body.cards as Omit<Cards, 'id' | 'hash' | 'createdAt' | 'graphHash'>
        const p = pushCards(id, draft)
        if (!p) return Response.json({ error: '프로젝트 또는 activeGraph 없음' }, { status: 404 })
        return Response.json({ ok: true, project: p })
      }
      case 'push_characters': {
        const draft = body.characters as Omit<Characters, 'id' | 'hash' | 'createdAt' | 'cardsHash'>
        const p = pushCharacters(id, draft)
        if (!p) return Response.json({ error: '프로젝트 또는 activeCards 없음' }, { status: 404 })
        return Response.json({ ok: true, project: p })
      }
      case 'save_snapshot': {
        const input = body.snapshot as SaveSnapshotInput
        const result = saveSnapshot(id, input ?? {})
        if (!result) return Response.json({ error: '프로젝트 없음' }, { status: 404 })
        return Response.json({ ok: true, project: result.project, pushed: result.pushed })
      }
      case 'set_active': {
        const layer = body.layer as Layer
        const versionId = body.versionId as string
        const p = setActive(id, layer, versionId)
        if (!p) return Response.json({ error: '프로젝트 또는 버전 없음' }, { status: 404 })
        return Response.json({ ok: true, project: p })
      }
      case 'update_version_note': {
        const layer = body.layer as Layer
        const versionId = body.versionId as string
        const note = String(body.note ?? '')
        const p = updateVersionNote(id, layer, versionId, note)
        if (!p) return Response.json({ error: '프로젝트 또는 버전 없음' }, { status: 404 })
        return Response.json({ ok: true, project: p })
      }
      case 'update_title': {
        const project = readProject(id)
        if (!project) return Response.json({ error: '프로젝트 없음' }, { status: 404 })
        project.title = String(body.title ?? project.title)
        project.updatedAt = new Date().toISOString()
        fs.writeFileSync(
          path.join(PROJECTS_DIR_V2, `${id}.json`),
          JSON.stringify(project, null, 2),
          'utf-8',
        )
        return Response.json({ ok: true, project })
      }
      default:
        return Response.json({ error: '알 수 없는 op' }, { status: 400 })
    }
  } catch (err) {
    console.error('projects PATCH error:', err)
    return Response.json({ error: (err as Error).message }, { status: 500 })
  }
}

// DELETE /api/projects/[id]
export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const fp = path.join(PROJECTS_DIR_V2, `${id}.json`)
  if (fs.existsSync(fp)) fs.unlinkSync(fp)
  return Response.json({ ok: true })
}

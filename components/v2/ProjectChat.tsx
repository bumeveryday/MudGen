'use client'

/**
 * 우측 슬라이드 챗 패널 — 로컬 Ollama (gemma4:e4b) 와 대화.
 * 현재 프로젝트 상태(hook/graph/cards/characters)는 서버에서 자동 주입되므로
 * 클라이언트는 projectId 만 넘긴다.
 *
 * 주의:
 * - Ollama 첫 토큰까지 5~20초 걸릴 수 있음 → 입력은 잠그되 abort 는 가능.
 * - 메시지 자동 스크롤은 사용자가 위로 스크롤한 동안에는 작동 안 함 (방해 방지).
 * - 컨텍스트 미리보기는 서버에서 SSE 첫 이벤트로 받은 system 프롬프트.
 */

import { useState, useRef, useEffect, useCallback } from 'react'
import { readOpenRouterStream } from '@/lib/streaming'

interface Props {
  projectId: string | null
  open: boolean
  onClose: () => void
}

interface Msg {
  role: 'user' | 'assistant'
  content: string
}

export function ProjectChat({ projectId, open, onClose }: Props) {
  const [messages, setMessages] = useState<Msg[]>([])
  const [input, setInput] = useState('')
  const [streaming, setStreaming] = useState(false)
  const [streamText, setStreamText] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [systemPreview, setSystemPreview] = useState<string | null>(null)
  const [showPreview, setShowPreview] = useState(false)

  const abortRef = useRef<AbortController | null>(null)
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const stickToBottomRef = useRef(true)
  const inputRef = useRef<HTMLTextAreaElement | null>(null)

  // 패널 열릴 때 입력 포커스
  useEffect(() => {
    if (open) {
      requestAnimationFrame(() => inputRef.current?.focus())
    }
  }, [open])

  // 자동 스크롤 — 사용자가 직접 위로 올렸으면 멈춤
  useEffect(() => {
    if (!stickToBottomRef.current) return
    const el = scrollRef.current
    if (!el) return
    el.scrollTop = el.scrollHeight
  }, [messages, streamText])

  function onScroll() {
    const el = scrollRef.current
    if (!el) return
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight
    stickToBottomRef.current = distance < 40
  }

  const send = useCallback(async () => {
    const text = input.trim()
    if (!text || streaming) return
    setError(null)
    const next: Msg[] = [...messages, { role: 'user', content: text }]
    setMessages(next)
    setInput('')
    setStreaming(true)
    setStreamText('')
    stickToBottomRef.current = true

    const ac = new AbortController()
    abortRef.current = ac

    try {
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId, messages: next }),
        signal: ac.signal,
      })

      if (!res.ok) {
        const j = await res.json().catch(() => ({}))
        throw new Error(j.error ?? `채팅 실패 (${res.status})`)
      }

      const onPrompt = (p: string) => setSystemPreview(p)
      const full = await readOpenRouterStream(res, setStreamText, ac.signal, onPrompt)
      const reply = full.trim()
      if (reply) {
        setMessages(prev => [...prev, { role: 'assistant', content: reply }])
      }
    } catch (e) {
      if ((e as Error).name === 'AbortError') {
        // 부분 응답이 있다면 보관
        if (streamText.trim()) {
          setMessages(prev => [...prev, { role: 'assistant', content: streamText.trim() + ' …(중단됨)' }])
        }
      } else {
        setError((e as Error).message)
      }
    } finally {
      setStreaming(false)
      setStreamText('')
      abortRef.current = null
    }
  }, [input, messages, projectId, streaming, streamText])

  function abort() {
    abortRef.current?.abort()
  }

  function clearChat() {
    if (streaming) return
    setMessages([])
    setError(null)
    setSystemPreview(null)
  }

  function onKey(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault()
      void send()
    }
  }

  return (
    <>
      {/* 백드롭 — 클릭 시 닫힘 (스트리밍 중에도 패널 자체는 살아있음) */}
      <div
        className={`fixed inset-0 bg-black/40 transition-opacity z-30 ${open ? 'opacity-100' : 'opacity-0 pointer-events-none'}`}
        onClick={onClose}
        aria-hidden="true"
      />
      <aside
        className={`fixed top-0 right-0 h-full w-full sm:w-[480px] md:w-[560px] bg-neutral-950 border-l border-amber-900/40 shadow-2xl z-40
          transform transition-transform duration-200 flex flex-col
          ${open ? 'translate-x-0' : 'translate-x-full'}`}
        role="dialog"
        aria-label="브레인스토밍 챗"
      >
        {/* 헤더 */}
        <div className="px-4 py-3 border-b border-amber-900/40 flex items-center justify-between bg-neutral-900/80 shrink-0">
          <div>
            <div className="text-amber-200 font-serif text-base leading-tight">브레인스토밍</div>
            <div className="text-[10px] text-neutral-500 font-mono">
              local · gemma4:e4b{projectId ? ' · 현 프로젝트 컨텍스트' : ''}
            </div>
          </div>
          <div className="flex gap-1.5 items-center">
            <button
              onClick={() => setShowPreview(s => !s)}
              disabled={!systemPreview}
              className="text-[10px] px-2 py-1 bg-neutral-800 text-neutral-300 rounded hover:bg-neutral-700 disabled:opacity-40"
              title="서버에 주입된 시스템 프롬프트 보기"
            >
              {showPreview ? '컨텍스트 ▲' : '컨텍스트 ▼'}
            </button>
            <button
              onClick={clearChat}
              disabled={streaming || messages.length === 0}
              className="text-[10px] px-2 py-1 bg-neutral-800 text-neutral-300 rounded hover:bg-neutral-700 disabled:opacity-40"
            >
              초기화
            </button>
            <button
              onClick={onClose}
              className="text-neutral-400 hover:text-amber-200 text-lg leading-none w-7 h-7 flex items-center justify-center"
              aria-label="닫기"
            >
              ✕
            </button>
          </div>
        </div>

        {/* 컨텍스트 미리보기 */}
        {showPreview && systemPreview && (
          <div className="px-4 py-2 bg-neutral-900/60 border-b border-amber-900/30 max-h-48 overflow-y-auto shrink-0">
            <pre className="text-[10px] text-neutral-400 whitespace-pre-wrap font-mono leading-relaxed">
              {systemPreview}
            </pre>
          </div>
        )}

        {/* 메시지 리스트 */}
        <div
          ref={scrollRef}
          onScroll={onScroll}
          className="flex-1 overflow-y-auto px-4 py-3 space-y-3"
        >
          {messages.length === 0 && !streaming && (
            <div className="text-neutral-500 text-sm text-center mt-8 px-4 leading-relaxed">
              현재 프로젝트 상태를 컨텍스트로 들고 있는 로컬 챗봇.<br />
              <span className="text-neutral-600">
                {projectId ? 'hook · graph · cards · characters 자동 주입.' : 'hook 입력 후엔 프로젝트 컨텍스트가 자동 주입됩니다.'}
              </span><br /><br />
              <span className="text-neutral-600 text-xs">
                예: &quot;이 hook 의 동기 후보 5개&quot;, &quot;C 캐릭터 비밀 다른 각도로&quot;, &quot;containment 이유 강화 아이디어&quot;
              </span>
            </div>
          )}

          {messages.map((m, i) => (
            <MessageBubble key={i} role={m.role} content={m.content} />
          ))}

          {streaming && (
            <MessageBubble role="assistant" content={streamText || '…'} pending />
          )}

          {error && (
            <div className="bg-red-900/40 border border-red-600/60 rounded p-2 text-red-200 text-xs">
              {error}
            </div>
          )}
        </div>

        {/* 입력 */}
        <div className="border-t border-amber-900/40 p-3 bg-neutral-900/60 shrink-0">
          <div className="flex gap-2 items-end">
            <textarea
              ref={inputRef}
              value={input}
              onChange={e => setInput(e.target.value)}
              onKeyDown={onKey}
              disabled={streaming}
              rows={2}
              placeholder={streaming ? '응답 중…' : 'Enter 전송 · Shift+Enter 줄바꿈'}
              className="flex-1 bg-neutral-950 border border-neutral-700 focus:border-amber-700 outline-none rounded px-2 py-1.5 text-sm text-neutral-100 resize-none disabled:opacity-50 font-sans"
            />
            {streaming ? (
              <button
                onClick={abort}
                className="px-3 py-2 bg-red-900/60 hover:bg-red-900 text-red-100 rounded text-xs font-serif"
              >
                중단
              </button>
            ) : (
              <button
                onClick={send}
                disabled={!input.trim()}
                className="px-3 py-2 bg-amber-700 hover:bg-amber-600 disabled:opacity-40 text-amber-50 rounded text-xs font-serif"
              >
                전송
              </button>
            )}
          </div>
        </div>
      </aside>
    </>
  )
}

function MessageBubble({
  role,
  content,
  pending,
}: {
  role: 'user' | 'assistant'
  content: string
  pending?: boolean
}) {
  const isUser = role === 'user'
  return (
    <div className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}>
      <div
        className={`max-w-[88%] rounded px-3 py-2 text-sm whitespace-pre-wrap break-words leading-relaxed
          ${isUser
            ? 'bg-amber-900/40 text-amber-100 border border-amber-800/50'
            : 'bg-neutral-800/70 text-neutral-100 border border-neutral-700'}
          ${pending ? 'opacity-80' : ''}
        `}
      >
        {content}
        {pending && <span className="inline-block w-1.5 h-3 bg-amber-300/80 ml-0.5 align-middle animate-pulse" />}
      </div>
    </div>
  )
}

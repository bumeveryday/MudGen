'use client'

import { useState } from 'react'

interface Props {
  prompt: string
  label: string
  value?: string
  onChange?: (text: string) => void
}

export function PromptPanel({ prompt, label, value, onChange }: Props) {
  const controlled = value !== undefined && onChange !== undefined
  const [open, setOpen] = useState(false)
  const [edited, setEdited] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [lastPrompt, setLastPrompt] = useState(prompt)

  if (prompt !== lastPrompt) {
    setLastPrompt(prompt)
    if (!controlled) setEdited(null)
    setCopied(false)
  }

  const text = controlled ? value! : (edited ?? prompt)
  const chars = text.length
  const isLocallyEdited = !controlled && edited !== null && edited !== prompt

  async function copy() {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      setCopied(false)
    }
  }

  function handleChange(v: string) {
    if (controlled) onChange!(v)
    else setEdited(v)
  }

  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        className="text-xs px-3 py-1.5 rounded bg-neutral-900/60 border border-amber-900/30 text-amber-300 hover:bg-neutral-800/80"
      >
        ▶ {label} 프롬프트 {controlled ? '편집' : '보기'} ({chars.toLocaleString()}자)
      </button>
    )
  }

  return (
    <div className="bg-neutral-900/60 rounded border border-amber-900/30 p-3 space-y-2">
      <div className="flex items-center justify-between">
        <div className="text-xs text-amber-300">
          ▼ {label} 프롬프트 <span className="text-neutral-500">· {chars.toLocaleString()}자</span>
          {isLocallyEdited && <span className="ml-2 text-amber-500">· 편집됨 (로컬, 서버 영향 없음)</span>}
          {controlled && <span className="ml-2 text-emerald-400">· 전송 시 이 내용 사용</span>}
        </div>
        <div className="flex gap-2">
          <button
            onClick={copy}
            className="text-xs px-2 py-1 rounded bg-amber-900/40 hover:bg-amber-800/60 text-amber-100"
          >
            {copied ? '✓ 복사됨' : '복사'}
          </button>
          <button
            onClick={() => setOpen(false)}
            className="text-xs px-2 py-1 rounded bg-neutral-800 hover:bg-neutral-700 text-neutral-300"
          >
            닫기
          </button>
        </div>
      </div>
      <textarea
        value={text}
        onChange={e => handleChange(e.target.value)}
        spellCheck={false}
        className="w-full min-h-[240px] p-2 rounded bg-neutral-950 border border-amber-900/40 text-neutral-100 text-xs font-mono leading-relaxed"
      />
      <div className="text-[11px] text-neutral-500">
        {controlled
          ? '이 프롬프트가 다음 생성 요청에 그대로 전송됩니다. 비우면 서버 기본 프롬프트로 자동 대체.'
          : '편집은 로컬 미리보기용. 브라우저 Gemini 등에 복사해 붙여넣을 때 참고하세요.'}
      </div>
    </div>
  )
}

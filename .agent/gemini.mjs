#!/usr/bin/env node
/**
 * @gemini runner — Google Gemini API (gemini-2.5-flash-lite)
 *
 * 사용법:
 *   node .agent/gemini.mjs "리뷰 요청"
 *   echo "코드 내용" | node .agent/gemini.mjs
 *   node .agent/gemini.mjs < diff.txt
 *
 * 환경변수: GEMINI_API_KEY (.env.local 또는 shell에서 설정)
 */

import { readFileSync, existsSync } from 'fs'
import { createInterface } from 'readline'
import { resolve, dirname } from 'path'
import { fileURLToPath } from 'url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(__dirname, '..')

const GEMINI_MODEL = 'gemini-2.5-flash-lite'
const GEMINI_BASE = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`

// .env.local에서 환경변수 로드
function loadEnv() {
  const envPath = resolve(ROOT, '.env.local')
  if (!existsSync(envPath)) return
  const lines = readFileSync(envPath, 'utf-8').split('\n')
  for (const line of lines) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const idx = trimmed.indexOf('=')
    if (idx === -1) continue
    const key = trimmed.slice(0, idx).trim()
    const val = trimmed.slice(idx + 1).trim()
    if (!process.env[key]) process.env[key] = val
  }
}

// gemini 시스템 프롬프트 로드
function loadSystemPrompt() {
  const rulesPath = resolve(__dirname, 'rules/gem.md')
  if (!existsSync(rulesPath)) return '너는 시니어 풀스택 리뷰어야.'
  const raw = readFileSync(rulesPath, 'utf-8')
  return raw.replace(/^---[\s\S]*?---\n/, '').trim()
}

// stdin 또는 args에서 task 읽기
async function readTask() {
  const args = process.argv.slice(2).join(' ').trim()
  if (args) return args

  if (process.stdin.isTTY) {
    console.error('사용법: node .agent/gemini.mjs "리뷰 요청" 또는 stdin으로 입력')
    process.exit(1)
  }

  return new Promise((resolve) => {
    const rl = createInterface({ input: process.stdin })
    const lines = []
    rl.on('line', (line) => lines.push(line))
    rl.on('close', () => resolve(lines.join('\n')))
  })
}

async function main() {
  loadEnv()

  const apiKey = process.env.GEMINI_API_KEY
  if (!apiKey) {
    console.error('❌ GEMINI_API_KEY가 없습니다. .env.local을 확인하세요.')
    process.exit(1)
  }

  const task = await readTask()
  const systemPrompt = loadSystemPrompt()

  console.error(`🔍 @gemini (${GEMINI_MODEL}) 검토 중...\n`)

  const res = await fetch(`${GEMINI_BASE}?key=${apiKey}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: systemPrompt }] },
      contents: [{ role: 'user', parts: [{ text: task }] }],
      generationConfig: { maxOutputTokens: 8000 },
    }),
  })

  if (!res.ok) {
    const err = await res.text()
    console.error('❌ Gemini API 오류:', err)
    process.exit(1)
  }

  const data = await res.json()
  const text = data.candidates?.[0]?.content?.parts?.[0]?.text ?? '[응답 없음]'
  process.stdout.write(text + '\n')
}

main().catch((e) => {
  console.error('❌ 오류:', e.message)
  process.exit(1)
})

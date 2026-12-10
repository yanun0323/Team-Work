// Making, renaming and binning files and folders in the file browser: the tree asks the backend, then shows the
// folder as it is now, and what was kept by path (drafts, open folders, the open sheet) follows the change.
import { act, createRef } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { userEvent } from 'vitest/browser'
import './fusion.css'
import { Files } from './FileBrowser'
import { FileDetail } from './FileSheets'
import { draftAt, draftOf, editDraftText, setDraft, useFileDrafts, viewOf } from './fileDrafts'
import type { Item } from './DrawerDetail'

let root: Root | null = null
let box: HTMLDivElement | null = null

/** The project on the fake disk: every path, with whether it is a folder. */
let disk: Map<string, 'file' | 'dir'>
let sent: { method: string; url: string; body?: unknown }[]
/** The answer the next change gets instead of being done. */
let refuse: { status: number; code: string; message: string } | null

const entries = (parent: string) => [...disk].filter(([p]) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '') === parent)
  .map(([path, kind]) => ({ name: path.slice(path.lastIndexOf('/') + 1), path, kind }))
  .sort((a, b) => a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name))

async function backend(url: string, init?: RequestInit) {
  const method = init?.method ?? 'GET'
  const u = new URL(url, location.href)
  const body = init?.body ? JSON.parse(init.body as string) : undefined
  if (method !== 'GET') sent.push({ method, url: u.pathname + u.search, body })
  if (method !== 'GET' && refuse) return Response.json({ error: refuse }, { status: refuse.status })
  if (u.pathname.endsWith('/file')) return Response.json({ text: '', hash: 'h' })
  if (method === 'GET') return Response.json({ entries: entries(u.searchParams.get('path') ?? ''), truncated: false })
  if (method === 'POST') {
    const path = body.parent ? `${body.parent}/${body.name}` : body.name
    disk.set(path, body.kind)
    return Response.json({ name: body.name, path, kind: body.kind }, { status: 201 })
  }
  if (method === 'PATCH') {
    const parent = body.path.includes('/') ? body.path.slice(0, body.path.lastIndexOf('/')) : ''
    const to = parent ? `${parent}/${body.name}` : body.name
    const kind = disk.get(body.path)!
    for (const [p, k] of [...disk]) {
      if (p === body.path || p.startsWith(`${body.path}/`)) {
        disk.delete(p)
        disk.set(to + p.slice(body.path.length), k)
      }
    }
    return Response.json({ name: body.name, path: to, kind })
  }
  const path = u.searchParams.get('path')!
  for (const p of [...disk.keys()]) if (p === path || p.startsWith(`${path}/`)) disk.delete(p)
  return new Response(null, { status: 204 })
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  disk = new Map([['docs', 'dir'], ['docs/a.md', 'file'], ['readme.md', 'file']])
  sent = []
  refuse = null
  vi.stubGlobal('fetch', vi.fn(backend))
  useFileDrafts.setState({ drafts: {}, views: {}, dirs: {}, leaving: null })
})

afterEach(async () => {
  await act(async () => root?.unmount())
  box?.remove()
  root = null
  box = null
  vi.unstubAllGlobals()
})

async function show(node: React.ReactNode) {
  if (!box) {
    box = document.createElement('div')
    box.className = 'fusion-stage'
    document.body.append(box)
    root = createRoot(box)
  }
  await act(async () => root!.render(node))
}

/** Lets the requests answer and the tree draw what they brought. */
const settle = () => act(async () => {
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0))
  await new Promise((r) => requestAnimationFrame(r))
})

const row = (path: string) => document.querySelector<HTMLElement>(`.fx-files-row[data-path="${path}"]`)
const toolOf = (path: string, label: string) =>
  row(path)!.closest('.fx-files-line')!.querySelector<HTMLButtonElement>(`.fx-files-tools [aria-label="${label}"]`)!

function tree(open: string | null = null) {
  const opened: Item[] = []
  const replaced: (Item | null)[] = []
  return { opened, replaced, node: <Files teamId="t" open={open} onOpen={(x) => opened.push(x)} onReplace={(x) => replaced.push(x)} /> }
}

it('makes a file in the project, then opens it; a name ending in / makes a folder', async () => {
  const t = tree()
  await show(t.node)
  await settle()
  await userEvent.click(document.querySelector<HTMLButtonElement>('.fx-task-new')!)
  await userEvent.keyboard('notes.md{Enter}')
  await settle()
  expect(sent).toEqual([{ method: 'POST', url: '/api/v1/teams/t/tree', body: { parent: '', name: 'notes.md', kind: 'file' } }])
  expect(t.opened).toEqual([{ kind: 'file', path: 'notes.md' }])
  expect(row('notes.md')).not.toBeNull()
  expect(document.querySelector('.fx-files-input')).toBeNull()

  // in a folder, from its row: the folder opens to take it
  await userEvent.hover(row('docs')!)
  await userEvent.click(toolOf('docs', '在 docs 裡新增'))
  expect(viewOf(useFileDrafts.getState().views, 't').expanded).toEqual(['docs'])
  await userEvent.keyboard('img/')
  expect(document.querySelector('.fx-files-naming .fx-files-icon-folder')).not.toBeNull()
  await userEvent.keyboard('{Enter}')
  await settle()
  expect(sent[1]).toEqual({ method: 'POST', url: '/api/v1/teams/t/tree', body: { parent: 'docs', name: 'img', kind: 'dir' } })
  expect(row('docs/img')).not.toBeNull()
  expect(document.activeElement).toBe(row('docs/img'))
})

it('lets a name be, on Esc or left empty, and keeps the box with what went wrong', async () => {
  const t = tree()
  await show(t.node)
  await settle()
  await userEvent.click(document.querySelector<HTMLButtonElement>('.fx-task-new')!)
  await userEvent.keyboard('x{Escape}')
  expect(document.querySelector('.fx-files-input')).toBeNull()
  await userEvent.click(document.querySelector<HTMLButtonElement>('.fx-task-new')!)
  await userEvent.keyboard('{Enter}')
  expect(document.querySelector('.fx-files-input')).toBeNull()
  expect(sent).toEqual([])

  refuse = { status: 409, code: 'conflict', message: '已經有 readme.md' }
  await userEvent.click(document.querySelector<HTMLButtonElement>('.fx-task-new')!)
  await userEvent.keyboard('readme.md{Enter}')
  await settle()
  const input = document.querySelector<HTMLInputElement>('.fx-files-input')!
  expect(input.getAttribute('aria-invalid')).toBe('true')
  expect(document.querySelector('[role="alert"]')?.textContent).toBe('已經有 readme.md')
  expect(document.activeElement).toBe(input)
  // a slash inside a name is not sent
  await userEvent.clear(input)
  await userEvent.keyboard('a/b.md{Enter}')
  expect(document.querySelector('[role="alert"]')?.textContent).toBe('名稱不能有 /')
  expect(sent).toHaveLength(1)
})

it('renames a folder in place, its drafts, open folders and open file following it', async () => {
  setDraft('t', 'docs/a.md', draftOf('a', 'h'))
  editDraftText('t', 'docs/a.md', 'mine')
  useFileDrafts.setState({ views: { t: { expanded: ['docs'] } } })
  const t = tree('file:docs/a.md')
  await show(t.node)
  await settle()
  await userEvent.hover(row('docs')!)
  await userEvent.click(toolOf('docs', '改名'))
  const input = document.querySelector<HTMLInputElement>('.fx-files-input')!
  expect(input.value).toBe('docs')
  expect([input.selectionStart, input.selectionEnd]).toEqual([0, 4])
  await userEvent.keyboard('notes{Enter}')
  await settle()
  expect(sent).toEqual([{ method: 'PATCH', url: '/api/v1/teams/t/tree', body: { path: 'docs', name: 'notes' } }])
  expect(draftAt('t', 'notes/a.md')?.text).toBe('mine')
  expect(draftAt('t', 'docs/a.md')).toBeUndefined()
  expect(viewOf(useFileDrafts.getState().views, 't').expanded).toEqual(['notes'])
  expect(t.replaced).toEqual([{ kind: 'file', path: 'notes/a.md' }])
  expect(row('notes/a.md')).not.toBeNull()
  expect(document.activeElement).toBe(row('notes'))
})

it('puts a folder in the Trash only on the second press, and puts away the file open inside it', async () => {
  setDraft('t', 'docs/a.md', draftOf('a', 'h'))
  useFileDrafts.setState({ views: { t: { expanded: ['docs'] } } })
  const t = tree('file:docs/a.md')
  await show(t.node)
  await settle()
  await userEvent.hover(row('docs')!)
  await userEvent.click(toolOf('docs', '刪除'))
  expect(sent).toEqual([])
  await userEvent.click(toolOf('docs', '確定刪除這個資料夾'))
  await settle()
  expect(sent).toEqual([{ method: 'DELETE', url: '/api/v1/teams/t/tree?path=docs' }])
  expect(row('docs')).toBeNull()
  expect(t.replaced).toEqual([null])
  expect(draftAt('t', 'docs/a.md')).toBeUndefined()
  expect(viewOf(useFileDrafts.getState().views, 't').expanded).toEqual([])
})

it('says why a folder could not go to the Trash, under its row', async () => {
  const t = tree()
  await show(t.node)
  await settle()
  refuse = { status: 502, code: 'unavailable', message: '要 macOS 15 以上才能移到垃圾桶' }
  await userEvent.hover(row('docs')!)
  await userEvent.click(toolOf('docs', '刪除'))
  await userEvent.click(toolOf('docs', '確定刪除這個資料夾'))
  await settle()
  expect(row('docs')).not.toBeNull()
  expect(document.querySelector('[role="alert"]')?.textContent).toBe('要 macOS 15 以上才能移到垃圾桶')
})

const head = { title: createRef<HTMLHeadingElement>(), tid: 'h' }

it("renames a file by its sheet's title, and bins it from the sheet", async () => {
  const moved: string[] = []
  let gone = 0
  await show(<FileDetail teamId="t" path="docs/a.md" editing={false} onEdit={() => {}} onMoved={(p) => moved.push(p)} onGone={() => gone++} {...head} />)
  await settle()
  const name = document.querySelector<HTMLInputElement>('.fx-files-title')!
  expect(name.value).toBe('a.md')
  // Esc puts the name back and renames nothing
  await userEvent.click(name)
  await userEvent.keyboard('{Backspace}{Backspace}{Escape}')
  expect(name.value).toBe('a.md')
  expect(sent).toEqual([])
  await userEvent.clear(name)
  await userEvent.keyboard('b.md{Enter}')
  await settle()
  expect(sent).toEqual([{ method: 'PATCH', url: '/api/v1/teams/t/tree', body: { path: 'docs/a.md', name: 'b.md' } }])
  expect(moved).toEqual(['docs/b.md'])

  await show(<FileDetail teamId="t" path="docs/b.md" editing={false} onEdit={() => {}} onMoved={(p) => moved.push(p)} onGone={() => gone++} {...head} />)
  await settle()
  await userEvent.click(document.querySelector<HTMLButtonElement>('.fx-tools [aria-label="刪除"]')!)
  await userEvent.click(document.querySelector<HTMLButtonElement>('.fx-tools [aria-label="確定刪除這個檔案"]')!)
  await settle()
  expect(sent[1]).toEqual({ method: 'DELETE', url: '/api/v1/teams/t/tree?path=docs%2Fb.md' })
  expect(gone).toBe(1)
})

it('keeps the name and says why when a rename is refused', async () => {
  refuse = { status: 409, code: 'conflict', message: '已經有 b.md' }
  const moved: string[] = []
  await show(<FileDetail teamId="t" path="docs/a.md" editing={false} onEdit={() => {}} onMoved={(p) => moved.push(p)} onGone={() => {}} {...head} />)
  await settle()
  const name = document.querySelector<HTMLInputElement>('.fx-files-title')!
  await userEvent.clear(name)
  await userEvent.keyboard('b.md{Enter}')
  await settle()
  expect(name.value).toBe('a.md')
  expect(moved).toEqual([])
  expect(document.querySelector('[role="alert"]')?.textContent).toBe('已經有 b.md')
})

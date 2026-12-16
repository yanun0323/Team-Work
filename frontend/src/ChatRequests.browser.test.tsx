// Use the real request path, but hold responses until after the next keystroke or chat change.
import { act, createRef } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { userEvent } from 'vitest/browser'
import './fusion.css'
import { ChatSheet } from './ChatSheet'
import { readDraft, saveDraft } from './chatDraft'
import { seedWorld } from './core/data/seed'
import { AIRPORT_STAFF_LOOK } from './core/domain/sim'
import type { Chat } from './core/domain/types'
import { useStore } from './core/store'

vi.mock('./core/mode', () => ({ MOCK: false }))

const file = (i: number) => ({ name: `${i}.txt`, url: `/files/${i}` })
const chat = (id: string): Chat => ({ id, teamId: '', replicaId: '', name: '', look: AIRPORT_STAFF_LOOK,
  model: 'gpt-5.5', createdAt: 0, tokens: 0, messages: [{ at: 0, from: 'user', text: 'old' }] })
const held: { path: string; body: unknown; answer: (r: Response) => void }[] = []
let root: Root
let box: HTMLDivElement
let id: string
let seq = 0
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  id = `case-${++seq}`
  const w = seedWorld()
  w.chats = { [id]: chat(id) }
  useStore.setState({ world: w })
  vi.stubGlobal('fetch', (path: string, init: RequestInit) => {
    if (!path.includes('/chats') && !path.endsWith('/attachments')) return Promise.resolve(Response.json({ folder: true }))
    const body = typeof init.body === 'string' ? JSON.parse(init.body) : init.body
    return new Promise<Response>((answer) => held.push({ path, body, answer }))
  })
  box = document.createElement('div')
  box.style.cssText = 'display:flex;flex-direction:column;width:620px;height:600px'
  document.body.append(box)
  root = createRoot(box)
})
afterEach(() => {
  act(() => root.unmount())
  box.remove()
  held.length = 0
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})
const noop = () => {}
const show = async (current = id, teamId = '', inactive = false) => act(async () => root.render(
  <ChatSheet key={current} inactive={inactive} id={current || undefined} teamId={teamId} title={createRef()} tid="chat" crewOpen={false} image={null} chat={null} made={null}
    onCrew={noop} onFile={noop} onSkill={noop} onImage={noop} onHandOff={noop} onOpenChat={noop}
    onOpenMade={noop} onProvider={noop} onGoneChat={noop} />,
))
const input = () => box.querySelector('textarea')!
const button = (name: string) => [...box.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === name || b.textContent === name)!
const click = (name: string) => act(async () => { button(name).click() })
const reply = (status: number, data?: unknown) => act(async () => {
  held.shift()!.answer(status === 204 ? new Response(null, { status }) : Response.json(data ?? { error: { code: 'conflict', message: 'changed' } }, { status }))
})

it('restores a rejected message and attachments even after switching chats; never retries by itself', async () => {
  const draft = { text: 'first', images: [file(1)] }
  saveDraft(id, draft)
  await show()
  await click('發送')
  expect(held[0].body).toMatchObject({ text: 'first', files: draft.images })
  await show('')
  await reply(400)
  expect(input().value).toBe('')
  await show()
  expect(readDraft(id)).toEqual(draft)
  expect(input().value).toBe('first')
  expect(held).toHaveLength(0)
})

it('keeps both drafts when a send fails after more typing', async () => {
  saveDraft(id, { text: 'first', images: [file(1)] })
  await show()
  await click('發送')
  await act(async () => { await userEvent.type(input(), 'next') })
  await reply(503)
  expect(input().value).toBe('next')
  await click('取回草稿')
  expect(readDraft(id)).toEqual({ text: 'first', images: [file(1)] })
  await click('發送')
  await reply(204)
  await click('取回草稿')
  expect(input().value).toBe('next')
})

it('moves the next draft to the new chat, not into the request that created it', async () => {
  saveDraft('new:', { text: 'first', images: [] })
  await show('')
  await click('發送')
  expect(input().value).toBe('')
  await act(async () => { await userEvent.type(input(), 'next') })
  expect(held[0].body).toMatchObject({ text: 'first' })
  await reply(201, chat(id))
  expect(input().value).toBe('next')
  expect(readDraft(id).text).toBe('next')
  expect(readDraft('new:').text).toBe('')
})

it('keeps a file pasted for the next message while creating a chat, even when it uploads last', async () => {
  saveDraft('new:', { text: 'first', images: [] })
  await show('')
  await click('發送')
  const clipboardData = new DataTransfer()
  clipboardData.items.add(new File(['contents'], 'next.txt'))
  await act(async () => { input().dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true })) })
  expect(held.map((r) => r.path)).toEqual(['/api/v1/airport/chats?chats=paged', '/api/v1/attachments'])
  await reply(201, chat(id))
  await reply(200, { url: '/files/next' })
  expect(readDraft(id).images).toEqual([{ name: 'next.txt', url: '/files/next' }])
  expect(readDraft('new:').images).toEqual([])
})

it('confirms replacing a draft and waits for a successful rewind', async () => {
  const draft = { text: 'draft', images: [file(1)] }
  saveDraft(id, draft)
  await show()
  await click('編輯這則訊息')
  expect(held).toHaveLength(0)
  await click('確定取代草稿')
  expect(readDraft(id)).toEqual(draft)
  await reply(409)
  expect(readDraft(id)).toEqual(draft)
  await click('編輯這則訊息')
  await click('確定取代草稿')
  await reply(204)
  expect(readDraft(id)).toEqual({ text: 'old', images: [] })
})

const queue = () => useStore.getState().act((w) => {
  w.chats[id].queue = [{ id: 'q', at: 1, text: 'queued', files: [file(7)] }]
})
it('does not remove a queued message if its attachments will not fit', async () => {
  queue()
  saveDraft(id, { text: '', images: [1, 2, 3, 4, 5, 6].map(file) })
  await show()
  await click('編輯排隊的訊息')
  expect(held).toHaveLength(0)
  expect(box.textContent).toContain('最多 6 個')
})

it('waits for unqueue, ignores a second click, and appends only on success', async () => {
  queue()
  saveDraft(id, { text: 'draft', images: [file(1)] })
  await show()
  await click('編輯排隊的訊息')
  await click('編輯排隊的訊息')
  expect(held).toHaveLength(1)
  expect(input().value).toBe('draft')
  await reply(404)
  expect(input().value).toBe('draft')
  await click('編輯排隊的訊息')
  await reply(204)
  expect(readDraft(id)).toEqual({ text: 'draft\nqueued', images: [file(1), file(7)] })
})

it('rejects a meeting over capacity before sending, including multiple invitations with one seat left', async () => {
  const r = Object.values(useStore.getState().world.replicas).find((x) => x.name === 'Juno')!
  useStore.getState().act((w) => {
    const guests = Array.from({ length: 6 }, (_, i) => {
      const name = `Guest${i}`
      w.replicas[name] = { ...r, id: name, name }
      return { replicaId: name, name, look: r.look, model: r.model }
    })
    Object.assign(w.chats[id], { replicaId: r.id, teamId: r.teamId, guests: guests.slice(0, 4) })
  })
  saveDraft(id, { text: '@Guest4 @Guest5 hello', images: [] })
  await show(id, r.teamId)
  expect(button('發送').disabled).toBe(true)
  expect(box.textContent).toContain('最多 6 位員工')
  expect(held).toHaveLength(0)
})

it('keeps a covered chat unread until it is in front again', async () => {
  vi.spyOn(document, 'hasFocus').mockReturnValue(true)
  useStore.getState().act((w) => { w.chats[id].unread = true })
  await show(id, '', true)
  expect(held).toHaveLength(0)
  await show()
  expect(held.map((x) => x.path)).toEqual([`/api/v1/chats/${id}/read`])
  await reply(204)
})

it('only acknowledges a visible, loaded version at the bottom, not a failed page or a background tab', async () => {
  const focus = vi.spyOn(document, 'hasFocus').mockReturnValue(true)
  const messages = Array.from({ length: 30 }, (_, i) => ({ at: i, from: 'agent', text: `reply ${i}` }))
  const history = (version: string) => ({ version, count: messages.length, changedFrom: 0, preview: '', sortAt: 0 })
  useStore.getState().act((w) => { Object.assign(w.chats[id], { unread: true, history: history('a'), messages: [] }) })
  await show()
  expect(held).toHaveLength(1)
  await reply(503)
  expect(held).toHaveLength(0)
  await click('重試')
  focus.mockReturnValue(false)
  await reply(200, { version: 'a', messages, total: 30, start: 0 })
  expect(held).toHaveLength(0)
  const log = box.querySelector<HTMLElement>('.fx-room-log')!
  const scroll = (top: number) => act(async () => { log.scrollTop = top; log.dispatchEvent(new Event('scroll')) })
  await scroll(0)
  focus.mockReturnValue(true)
  await act(async () => { window.dispatchEvent(new Event('focus')) })
  expect(held).toHaveLength(0)
  await scroll(log.scrollHeight)
  expect(held.map((x) => x.path)).toEqual([`/api/v1/chats/${id}/read?version=a`])
  await reply(204)
})

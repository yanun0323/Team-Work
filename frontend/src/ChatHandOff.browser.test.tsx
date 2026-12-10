// A company chat handed to another employee, in WebKit: the copy opens on a sheet over the chat, which stays.
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import './fusion.css'
import { Detail, type Item } from './DrawerDetail'
import { useStore } from './core/store'

let root: Root | null = null
let box: HTMLDivElement | null = null

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('fetch', async () => Response.json({}))
})

afterEach(async () => {
  await act(async () => root?.unmount())
  root = null
  box?.remove()
  box = null
  vi.unstubAllGlobals()
})

it('opens the copy handed to another employee on a sheet of its own, over the chat it came from', async () => {
  const w = useStore.getState().world
  expect(w.chats['chat-cart'].teamId).toBeTruthy()
  const chat = w.chats['chat-cart']
  const pushed: Item[] = []
  const noop = () => {}
  box = document.createElement('div')
  box.style.cssText = 'display:flex;flex-direction:column;width:620px;height:600px'
  document.body.append(box)
  root = createRoot(box)
  await act(async () => root!.render(
    <Detail item={{ kind: 'chat', id: chat.id }} teamId={chat.teamId} depth={0} covered={false} leaving={false}
      onGone={noop} onBack={noop} onDone={noop} onClear={noop} onPush={(x) => pushed.push(x)} />,
  ))
  await act(async () => { box!.querySelector<HTMLButtonElement>('.fx-chat-foot button[aria-label="交給…"]')!.click() })
  const to = document.querySelector<HTMLButtonElement>('.fx-handoff-menu [role="menuitem"]')!
  await act(async () => { to.click() })
  await act(async () => { await new Promise((r) => setTimeout(r, 20)) })
  expect(pushed).toHaveLength(1)
  expect(pushed[0].kind).toBe('chat')
  const id = (pushed[0] as { id: string }).id
  expect(id).not.toBe(chat.id)
  expect(useStore.getState().world.chats[id]).toBeTruthy()
})

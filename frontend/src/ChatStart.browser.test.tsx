// A new company chat, in WebKit: "@" in the message picks who it is with, the first chairing, in place of the bar's picks.
import { act, createRef } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import './fusion.css'
import { ChatSheet } from './ChatSheet'
import { draftKey, saveDraft } from './chatDraft'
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

it('starts a new chat with those "@" mentions, the first chairing, greying the picks in the bar', async () => {
  const w = useStore.getState().world
  const byName = (name: string) => Object.values(w.replicas).find((r) => r.name === name)!
  const juno = byName('Juno'), theo = byName('Theo')
  const teamId = juno.teamId
  saveDraft(draftKey(undefined, teamId), { text: '@Juno @Theo 一起看結帳頁', images: [] })
  let started = ''
  box = document.createElement('div')
  box.style.cssText = 'display:flex;flex-direction:column;width:620px;height:600px'
  document.body.append(box)
  root = createRoot(box)
  const noop = () => {}
  await act(async () => root!.render(
    <ChatSheet teamId={teamId} title={createRef()} tid="chat" crewOpen={false} image={null} chat={null} made={null}
      onCrew={noop} onFile={noop} onSkill={noop} onImage={noop} onHandOff={noop} onOpenChat={noop}
      onOpenMade={noop} onProvider={noop} onGoneChat={noop} onStarted={(id) => { started = id }} />,
  ))
  const pick = box.querySelector<HTMLButtonElement>('.fx-room-who .fx-control')!
  const several = box.querySelector<HTMLInputElement>('.fx-room-several input')!
  expect(pick.disabled).toBe(true)
  expect(pick.querySelector('.fx-pick-names')!.textContent).toBe('Juno、Theo')
  expect(several.disabled).toBe(true)
  expect(several.checked).toBe(true)

  await act(async () => { box!.querySelector<HTMLButtonElement>('.fx-room-send')!.click() })
  await act(async () => { await new Promise((r) => setTimeout(r, 20)) })
  const chat = useStore.getState().world.chats[started]
  expect(chat.replicaId).toBe(juno.id)
  expect(chat.guests?.map((g) => g.replicaId)).toEqual([theo.id])
})

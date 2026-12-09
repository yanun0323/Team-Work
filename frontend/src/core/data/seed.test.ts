import { describe, expect, it } from 'vitest'
import { seedWorld } from './seed'
import { tick } from '../domain/sim'
import { sourceOfId } from '../domain/sources'
import { setLanguage } from '../ops'

describe('seed world', () => {
  it('opens with two companies at work: a meeting waiting on the user, a reply on its way, and a chat at the airport', () => {
    const w = seedWorld()
    expect(Object.keys(w.teams)).toHaveLength(2)
    const meeting = w.chats['chat-meeting']
    expect(meeting.guests?.length).toBeGreaterThan(1)
    expect(meeting.question).toBeDefined()
    expect(w.chats['chat-cart'].replyAt).toBeDefined()
    expect(w.chats['chat-airport'].teamId).toBe('')
    // every company has replies to grow its building with
    for (const id of Object.keys(w.teams)) {
      expect(Object.values(w.chats).filter((c) => c.teamId === id).flatMap((c) => c.messages).some((m) => m.from === 'agent')).toBe(true)
    }
  })

  it('is written in English too, with the same draws, and stays English as it runs', () => {
    const zh = seedWorld()
    const en = seedWorld('en')
    const shape = (w: typeof zh) => Object.values(w.chats).map((c) => `${c.id}:${c.messages.length}:${c.replyAt}`)
    expect(shape(en)).toEqual(shape(zh))
    expect(en.teams[Object.keys(en.teams)[0]].name).toBe('Acme Store')
    for (let i = 0; i < 1200; i++) tick(en, 0.5)
    // a source's file is written in every language
    const shown = JSON.stringify(en, function (this: { id?: string }, k, v) {
      return k === 'source' && v?.kind === 'yaml' && sourceOfId(this.id ?? '') ? undefined : v
    })
    expect(shown.match(/.{0,30}\p{Script=Han}+.{0,30}/gu)).toBeNull()
  })

  it('starts again in the new language when the language changes under dev-mock, and not otherwise', () => {
    const w = seedWorld()
    const team = Object.keys(w.teams)[0]
    w.teams[team].prompt = 'mine'
    setLanguage(w, 'zh')
    expect(w.teams[team].prompt).toBe('mine')
    setLanguage(w, 'en')
    expect(w.language).toBe('en')
    expect(w.teams[team].name).toBe('Acme Store')
  })

  it('keeps running for ten simulated minutes without throwing', () => {
    const w = seedWorld()
    for (let i = 0; i < 1200; i++) tick(w, 0.5)
    expect(w.now).toBeGreaterThan(600)
  })
})

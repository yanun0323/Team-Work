import { describe, expect, it } from 'vitest'
import { seedWorld } from './data/seed'
import { STAFFING_ID, type Chat } from './domain/types'
import { busyIn, chatWaiting, keepsEscape, MAX_VISITORS, officePeople, teamAlerts, teamBusy, teamReplicas, teamReplies, teamWork, VISIT } from './model'

describe('officePeople', () => {
  // a quiet island 30 days in: one company, and two employees of the Immigration Office who have done nothing there yet
  function quiet() {
    const w = seedWorld()
    w.now = 30 * 24 * 3600
    w.chats = {}
    const teamId = Object.keys(w.teams)[0]
    const [a, b] = Object.values(w.replicas).filter((r) => r.teamId !== teamId)
    a.teamId = STAFFING_ID
    b.teamId = STAFFING_ID
    const own = teamReplicas(w, teamId).map((r) => r.id)
    return { w, teamId, a, b, own }
  }
  const chat = (w: ReturnType<typeof seedWorld>, teamId: string, replicaId: string, at: number, more: Partial<Chat> = {}) => {
    w.chats[`c-${replicaId}-${at}`] = {
      id: `c-${replicaId}-${at}`, teamId, replicaId, name: '', look: w.replicas[replicaId].look, model: '', tokens: 0, createdAt: at - 10,
      messages: [{ at, from: 'user', text: 'hi' }], ...more,
    }
  }
  it('shows only the company\'s own employees when no one from the office came', () => {
    const { w, teamId, own } = quiet()
    expect(officePeople(w, teamId).map((r) => r.id)).toEqual(own)
  })

  it('adds those who chatted there in the last seven days, after the company\'s own', () => {
    const { w, teamId, a, b, own } = quiet()
    chat(w, teamId, a.id, w.now - VISIT + 60)
    chat(w, teamId, b.id, w.now - VISIT - 60)
    expect(officePeople(w, teamId).map((r) => r.id)).toEqual([...own, a.id])
  })

  it('counts guests of a meeting there, and leaves out chats in other companies', () => {
    const { w, teamId, a, b, own } = quiet()
    chat(w, teamId, own[0], w.now - 60, { guests: [{ replicaId: b.id, name: '', look: b.look, model: '' }] })
    chat(w, 'elsewhere', a.id, w.now - 60)
    expect(officePeople(w, teamId).map((r) => r.id)).toEqual([...own, b.id])
  })

  it(`shows at most ${MAX_VISITORS}, the latest to come, in the office's own order`, () => {
    const { w, teamId, a, own } = quiet()
    // hired in this order; the last two came longest ago, and of the rest the last hired came latest
    const hours = [3, 2, 1, 5, 4]
    const ids = hours.map((_, k) => `v${k}`)
    ids.forEach((id, k) => (w.replicas[id] = { ...a, id, name: id, hiredAt: a.hiredAt + k + 1 }))
    ids.forEach((id, k) => chat(w, teamId, id, w.now - 3600 * hours[k]))
    expect(MAX_VISITORS).toBe(3)
    expect(officePeople(w, teamId).map((r) => r.id)).toEqual([...own, 'v0', 'v1', 'v2'])
  })

  it('counts them busy only while replying in this company', () => {
    const { w, teamId, a } = quiet()
    chat(w, 'elsewhere', a.id, w.now, { replyAt: w.now + 4 })
    expect(busyIn(w, a, teamId)).toBe(false)
    expect(teamBusy(w, teamId)).toBe(0)
    chat(w, teamId, a.id, w.now - 1, { replyAt: w.now + 4 })
    expect(busyIn(w, a, teamId)).toBe(true)
    // one of the office's at work here counts on its building, as they show in its office
    expect(teamBusy(w, teamId)).toBe(1)
  })
})

describe('a company at work', () => {
  const company = () => {
    const w = seedWorld()
    w.chats = {}
    const teamId = Object.keys(w.teams)[0]
    const [r] = teamReplicas(w, teamId)
    const chat = (id: string, more: Partial<Chat>) => {
      w.chats[id] = { id, teamId, replicaId: r.id, name: '', look: r.look, model: '', tokens: 0, createdAt: 0, messages: [], ...more }
    }
    return { w, teamId, r, chat }
  }

  it('counts its chats being replied to, and its employees writing them', () => {
    const { w, teamId, chat } = company()
    chat('a', { replyAt: 5 })
    chat('b', { replyAt: 5, speaker: teamReplicas(w, teamId)[1].id })
    chat('c', {})
    expect(teamWork(w, teamId)).toBe(2)
    expect(teamBusy(w, teamId)).toBe(2)
  })

  it('waits on the user for an unread chat or a question, once the reply has ended', () => {
    const { w, teamId, chat } = company()
    chat('a', { unread: true, replyAt: 5 })
    expect(teamAlerts(w, teamId).waitingChats).toBe(0)
    delete w.chats.a.replyAt
    chat('b', { question: { options: [] } })
    expect(teamAlerts(w, teamId).waitingChats).toBe(2)
    expect(chatWaiting(w, teamId)).toBe(true)
    expect(chatWaiting(w, 'elsewhere')).toBe(false)
  })

  it('counts the replies its employees wrote, the failed ones aside, or the backend\'s count when paged', () => {
    const { w, teamId, chat } = company()
    chat('a', { messages: [{ at: 1, from: 'user', text: 'hi' }, { at: 2, from: 'agent', text: 'yo' }, { at: 3, from: 'agent', text: 'x', failed: true }] })
    chat('b', { messages: [], history: { version: '1', changedFrom: 0, count: 40, preview: '', sortAt: 0, replies: 25 } })
    expect(teamReplies(w, teamId)).toBe(26)
    expect(teamReplies(w, 'elsewhere')).toBe(0)
  })
})

describe('keepsEscape', () => {
  it('leaves Esc to the box a draft is in, and to the lists and menus that take it first', () => {
    const asked: string[] = []
    const inside = { closest: (sel: string) => { asked.push(sel); return {} } } as unknown as Element
    expect(keepsEscape(inside)).toBe(true)
    // one selector, so what the page nests is what decides: an open list, a floating menu, or a box with a draft
    expect(asked).toHaveLength(1)
    expect(asked[0]).toContain('[data-esc="box"]')
    expect(asked[0]).toContain('[aria-expanded="true"][aria-haspopup="listbox"]')
    expect(asked[0]).toContain('[popover]')
    expect(keepsEscape({ closest: () => null } as unknown as Element)).toBe(false)
    expect(keepsEscape(null)).toBe(false)
  })
})

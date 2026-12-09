import { describe, expect, it } from 'vitest'
import {
  fire, updateReplica, createTeam, DEFAULT_MODEL, deleteBlueprint, deleteTeam, gitSources, updateBlueprint, updateSource, hire, tick,
  REPLY_TIME, createChat, handOffChat, rewindChat, retryChat, sayInChat, setChatChair, inviteToChat, MAX_CHAT_PEOPLE, AIRPORT_BLUEPRINT_ID,
} from './sim'
import type { GitSource, World } from './types'

function world(): World {
  const w: World = {
    now: 0, seq: 0, language: 'zh', teams: {}, providers: {}, blueprints: {}, sources: {}, replicas: {}, chats: {},
    nextDriftAt: Infinity, rng: 42, events: [],
  }
  w.blueprints.bp = {
    id: 'bp', name: 'Dev', source: { kind: 'yaml', text: '' },
    prompt: '', comment: '', skills: [], tools: [],
    look: { skin: '#fff', hair: '#000', shirt: '#00f', pants: '#333', extra: 'none' },
  }
  return w
}

/** A company with one employee. */
function setup() {
  const w = world()
  const team = createTeam(w, { name: 't', folder: '/tmp/t', targetBranch: 'main', branches: ['main'], initializedGit: false })
  hire(w, team.id, 'bp', 'a')
  return { w, team }
}

function run(w: World, seconds: number) {
  for (let i = 0; i < seconds * 2; i++) tick(w, 0.5)
}

describe('createTeam', () => {
  it('starts a new company with empty rules', () => {
    const w = world()
    const team = createTeam(w, { name: 't', folder: '/tmp/t', targetBranch: 'main', branches: ['main'], initializedGit: false })
    expect(team.prompt).toBe('')
  })
})

describe('chat tokens', () => {
  it('counts each reply, starts a fork at zero and keeps the count through a rewind', () => {
    const { w, team } = setup()
    const replica = Object.values(w.replicas)[0]
    const chat = createChat(w, { teamId: team.id, replicaId: replica.id, text: '嗨' })
    expect(chat.tokens).toBe(0)
    run(w, REPLY_TIME + 1)
    const used = chat.tokens
    expect(used).toBeGreaterThan(0)
    expect(handOffChat(w, chat.id, 1, chat.replicaId)?.tokens).toBe(0)
    rewindChat(w, chat.id, 0)
    expect(chat.tokens).toBe(used)
  })
})

describe('employees with settings of their own', () => {
  const own = { source: { kind: 'yaml' as const, text: '' }, prompt: '寫文件', comment: '', skills: [], tools: [], from: 'bp' }

  it('are theirs alone, kept off the blueprints, and go with them', () => {
    const { w, team } = setup()
    const bo = hire(w, team.id, '', 'Bo', undefined, {}, own)
    const mine = w.blueprints[bo.blueprintId]
    expect(mine).toMatchObject({ owner: bo.id, name: 'Bo', prompt: '寫文件', from: 'bp' })
    updateReplica(w, bo.id, { name: 'Bob', blueprintId: bo.blueprintId, model: bo.model, effort: bo.effort, look: bo.look }, { ...own, prompt: '改過' })
    expect(w.blueprints[bo.blueprintId]).toMatchObject({ id: mine.id, name: 'Bob', prompt: '改過' })
    // back to a blueprint: theirs go
    updateReplica(w, bo.id, { name: 'Bob', blueprintId: 'bp', model: bo.model, effort: bo.effort, look: bo.look })
    expect(w.blueprints[mine.id]).toBeUndefined()
    const cy = hire(w, team.id, '', 'Cy', undefined, {}, own)
    const theirs = cy.blueprintId
    fire(w, cy.id)
    expect(w.blueprints[theirs]).toBeUndefined()
  })
})

describe('meetings', () => {
  const meet = () => {
    const { w, team } = setup()
    const ada = Object.values(w.replicas)[0]
    const bea = hire(w, team.id, 'bp', 'Bea')
    const cy = hire(w, team.id, 'bp', 'Cy')
    const chat = createChat(w, { teamId: team.id, replicaId: ada.id, guests: [bea.id, cy.id], mentions: [bea.id, cy.id, ada.id], text: '@All 大家怎麼看' })
    return { w, team, ada, bea, cy, chat }
  }
  const saidBy = (chat: { messages: { from: string; by?: string }[] }) => chat.messages.filter((m) => m.from === 'agent').map((m) => m.by)

  it('has those mentioned reply in the order mentioned, and the chair alone when nobody is', () => {
    const { w, ada, bea, cy, chat } = meet()
    run(w, REPLY_TIME * 3 + 1)
    expect(saidBy(chat)).toEqual([bea.id, cy.id, ada.id])
    expect(chat.replyAt).toBeUndefined()
    sayInChat(w, chat.id, '@Cy @Ada', [], [], [cy.id, ada.id])
    run(w, REPLY_TIME * 2 + 1)
    expect(saidBy(chat).slice(3)).toEqual([cy.id, ada.id])
    sayInChat(w, chat.id, '好')
    run(w, REPLY_TIME * 3 + 1)
    expect(saidBy(chat).slice(5)).toEqual([ada.id])
  })

  it('starts with those picked or the first message mentions, with no line that they joined', () => {
    const { w, team, ada, bea } = meet()
    const dee = hire(w, team.id, 'bp', 'Dee')
    const chat = createChat(w, { teamId: team.id, replicaId: ada.id, guests: [bea.id], mentions: [dee.id], text: '@Dee 你好' })
    expect(chat.guests?.map((g) => g.replicaId)).toEqual([bea.id, dee.id])
    expect(chat.joins).toBeUndefined()
  })

  it('asks in whoever is mentioned and not in it yet, up to the most it holds', () => {
    const { w, team, chat } = meet()
    const more = [1, 2, 3, 4].map((i) => hire(w, team.id, 'bp', `p${i}`))
    run(w, REPLY_TIME * 3 + 1)
    sayInChat(w, chat.id, 'hi', [], [], more.map((r) => r.id))
    expect(chat.guests?.map((g) => g.replicaId)).toHaveLength(MAX_CHAT_PEOPLE - 1)
    expect(chat.next).toHaveLength(MAX_CHAT_PEOPLE - 4)
  })

  it('invites someone by hand only while nobody is replying, up to the most it holds', () => {
    const { w, team, chat } = meet()
    const more = [1, 2, 3, 4].map((i) => hire(w, team.id, 'bp', `p${i}`))
    inviteToChat(w, chat.id, more[0].id)
    expect(chat.guests).toHaveLength(2)
    run(w, REPLY_TIME * 3 + 1)
    inviteToChat(w, chat.id, more[0].id)
    expect(chat.joins).toEqual([{ before: chat.messages.length, replicaId: more[0].id, name: more[0].name }])
    sayInChat(w, chat.id, '@p2', [], [], [more[1].id])
    expect(chat.joins?.[1]).toEqual({ before: chat.messages.length, replicaId: more[1].id, name: more[1].name })
    expect(chat.messages.at(-1)?.text).toBe('@p2')
    run(w, REPLY_TIME + 1)
    for (const r of more) inviteToChat(w, chat.id, r.id)
    expect(chat.guests?.map((g) => g.replicaId)).toHaveLength(MAX_CHAT_PEOPLE - 1)
    expect(chat.replyAt).toBeUndefined()
  })

  it('has whoever failed to reply try again, and only that', () => {
    const { w, bea, chat } = meet()
    run(w, REPLY_TIME * 3 + 1)
    const before = chat.messages.length
    chat.messages.push({ at: w.now, from: 'agent', text: '（回覆失敗）', by: bea.id, failed: true })
    retryChat(w, chat.id)
    expect(chat.messages).toHaveLength(before)
    expect(chat.speaker).toBe(bea.id)
    expect(chat.replyAt).toBeDefined()
    run(w, REPLY_TIME + 1)
    const after = chat.messages.length
    retryChat(w, chat.id) // the last reply came
    expect(chat.messages).toHaveLength(after)
  })

  it('lets only the one mentioned alone, or the chair, ask the user', () => {
    const { w, ada, bea, chat } = meet()
    run(w, REPLY_TIME * 3 + 1)
    sayInChat(w, chat.id, '要先做哪個？')
    run(w, REPLY_TIME * 3 + 1)
    // the guests answer, the chair asks, and the round ends there
    expect(chat.question).toBeDefined()
    expect(chat.speaker).toBe(ada.id)
    sayInChat(w, chat.id, '@Bea 你覺得？', [], [], [bea.id])
    run(w, REPLY_TIME + 1)
    expect(chat.speaker).toBe(bea.id)
    expect(chat.question).toBeDefined()
  })

  it('changes chair, goes on with the next guest when the chair leaves, and hands off one-on-one, even to the chair', () => {
    const { w, ada, bea, cy, chat } = meet()
    run(w, REPLY_TIME * 3 + 1)
    setChatChair(w, chat.id, cy.id)
    expect([chat.replicaId, chat.guests?.map((g) => g.replicaId)]).toEqual([cy.id, [bea.id, ada.id]])
    fire(w, cy.id)
    expect(chat.replicaId).toBe(bea.id)
    expect(chat.guests?.map((g) => g.name)).toEqual(['Cy', ada.name])
    const chair = handOffChat(w, chat.id, 3, bea.id)!
    expect([chair.replicaId, chair.guests, chair.handoffs?.map((h) => [h.replicaId, h.chatId])]).toEqual([bea.id, undefined, [[bea.id, chat.id]]])
    const alone = handOffChat(w, chat.id, 3, ada.id)!
    expect([alone.replicaId, alone.guests]).toEqual([ada.id, undefined])
  })
})

describe('closing a company', () => {
  it('takes its people and chats, and leaves the rest running', () => {
    const { w, team } = setup()
    const other = createTeam(w, { name: 'o', folder: '/tmp/o', targetBranch: 'main', branches: ['main'], initializedGit: false })
    const keep = hire(w, other.id, 'bp', 'Keep')
    const chat = createChat(w, { teamId: team.id, replicaId: Object.values(w.replicas).find((r) => r.teamId === team.id)!.id, text: 'hi' })
    const kept = createChat(w, { teamId: other.id, replicaId: keep.id, text: 'hi' })
    deleteTeam(w, team.id, [], { removeFiles: false })
    expect(w.teams[team.id]).toBeUndefined()
    expect(Object.values(w.replicas)).toEqual([keep])
    expect(w.chats[chat.id]).toBeUndefined()
    expect(w.chats[kept.id]).toBeDefined()
    expect(w.blueprints.bp).toBeDefined()
    run(w, REPLY_TIME + 1)
  })
})

describe('blueprint sources', () => {
  const git = (upstream = true): GitSource => ({
    kind: 'git', repo: 'git@github.com:a/b', ref: 'v1.0.0', commit: 'old', latestRef: 'v1.1.0', latest: 'new',
    private: false, upstream,
  })

  it('reads the blueprint repo and every skill repo', () => {
    const w = world()
    const bp = w.blueprints.bp
    bp.source = git()
    bp.skills = [{ source: null, include: ['a'], exclude: [] }, { source: git(), include: null, exclude: [] }, { source: { kind: 'local', path: '~/.agents/' }, include: null, exclude: [] }]
    expect(gitSources(bp)).toEqual([bp.source, bp.skills[1].source])
  })

  it('records a failed update and keeps the version in use when the upstream is gone', () => {
    const w = world()
    const s = git(false)
    updateSource(w, s)
    expect(s.update).toEqual({ at: 0, ok: false, error: '找不到上游' })
    expect([s.ref, s.commit]).toEqual(['v1.0.0', 'old'])
  })

  it('moves to the newest version when an update works, and records every attempt', () => {
    const w = world()
    let worked = 0
    for (let i = 0; i < 40; i++) {
      const s = git()
      w.now = i
      updateSource(w, s)
      expect(s.update?.at).toBe(i)
      if (s.update?.ok) {
        worked++
        expect([s.ref, s.commit]).toEqual(['v1.1.0', 'new'])
      } else {
        expect(s.update?.error).toBeTruthy()
        expect([s.ref, s.commit]).toEqual(['v1.0.0', 'old'])
      }
    }
    // most updates work, some don't
    expect(worked).toBeGreaterThan(20)
    expect(worked).toBeLessThan(40)
  })

  it('updates only sources that are behind or unreachable', () => {
    const w = world()
    const bp = w.blueprints.bp
    const current = { ...git(), commit: 'new', ref: 'v1.1.0' }
    bp.source = current
    bp.skills = [{ source: git(false), include: ['x'], exclude: [] }]
    updateBlueprint(w, 'bp')
    expect(current.update).toBeUndefined()
    expect((bp.skills[0].source as GitSource).update?.ok).toBe(false)
  })
})

describe('deleting a blueprint', () => {
  it('waits until no employee anywhere is made from it', () => {
    const w = world()
    const team = createTeam(w, { name: 'A', folder: '/tmp/a', targetBranch: 'main', branches: ['main'], initializedGit: false })
    const r = hire(w, team.id, 'bp', 'Ann')
    expect(deleteBlueprint(w, 'bp')).toBe(false)
    expect(w.blueprints.bp).toBeDefined()
    delete w.replicas[r.id]
    expect(deleteBlueprint(w, 'bp')).toBe(true)
    expect(w.blueprints.bp).toBeUndefined()
  })

  it('moves everyone on it to another blueprint, then removes it', () => {
    const w = world()
    const a = createTeam(w, { name: 'A', folder: '/tmp/a', targetBranch: 'main', branches: ['main'], initializedGit: false })
    const b = createTeam(w, { name: 'B', folder: '/tmp/b', targetBranch: 'main', branches: ['main'], initializedGit: false })
    const ann = hire(w, a.id, 'bp', 'Ann')
    const bo = hire(w, b.id, 'bp', 'Bo')
    w.blueprints.to = { ...w.blueprints.bp, id: 'to', name: 'To' }
    w.blueprints.own = { ...w.blueprints.bp, id: 'own', owner: ann.id }
    const before = structuredClone([w.replicas[ann.id], w.replicas[bo.id]])
    for (const to of [undefined, 'bp', 'missing', 'own', AIRPORT_BLUEPRINT_ID]) {
      expect(deleteBlueprint(w, 'bp', to)).toBe(false)
      expect(w.blueprints.bp).toBeDefined()
      expect([w.replicas[ann.id].blueprintId, w.replicas[bo.id].blueprintId]).toEqual(['bp', 'bp'])
    }
    expect(deleteBlueprint(w, 'own', 'to')).toBe(false)
    expect(w.blueprints.own).toBeDefined()

    expect(deleteBlueprint(w, 'bp', 'to')).toBe(true)
    expect(w.blueprints.bp).toBeUndefined()
    expect([w.replicas[ann.id], w.replicas[bo.id]]).toEqual(before.map((r) => ({ ...r, blueprintId: 'to' })))
  })

  it('leaves the model to the employee', () => {
    const w = world()
    const team = createTeam(w, { name: 'A', folder: '/tmp/a', targetBranch: 'main', branches: ['main'], initializedGit: false })
    expect(hire(w, team.id, 'bp', 'Ann').model).toBe(DEFAULT_MODEL)
    expect(hire(w, team.id, 'bp', 'Bo', undefined, { model: 'gpt-5.5' }).model).toBe('gpt-5.5')
  })
})

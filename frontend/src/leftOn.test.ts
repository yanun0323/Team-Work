import { afterEach, expect, it, vi } from 'vitest'
import { keepLeftOn, leftOn, sheetsStill } from './leftOn'
import { emptyWorld } from './core/backend'
import type { Item } from './DrawerDetail'

afterEach(() => vi.unstubAllGlobals())

it('keeps what each drawer was left on apart, and reads nothing when there is nothing kept or no storage', () => {
  const kept = new Map<string, string>()
  vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) })
  expect(leftOn('team:a')).toBeNull()
  keepLeftOn('team:a', 'crew', [{ kind: 'crew', id: 'r1' }])
  keepLeftOn('airport', 'sources', [])
  expect(leftOn('team:a')).toEqual({ page: 'crew', sheets: [{ kind: 'crew', id: 'r1' }] })
  expect(leftOn('team:b')).toBeNull()
  expect(leftOn('airport')).toEqual({ page: 'sources', sheets: [] })
  kept.set('team-work.left-on.desk', '{not json')
  expect(leftOn('desk')).toBeNull()
  vi.stubGlobal('localStorage', { getItem: () => { throw new Error('denied') }, setItem: () => { throw new Error('denied') } })
  expect(leftOn('airport')).toBeNull()
  expect(() => keepLeftOn('airport', 'prefs', [])).not.toThrow()
})

it('opens the sheets again up to the first whose subject is gone, and never a picture', () => {
  const w = emptyWorld()
  w.chats.c = { id: 'c', teamId: 't', replicaId: '', name: '', look: { style: 'tower', seed: 0 } as never, model: 'm', tokens: 0, createdAt: 0, messages: [] }
  const chat: Item = { kind: 'chat', id: 'c' }
  const file: Item = { kind: 'file', path: 'a.md' }
  expect(sheetsStill(w, [chat, file])).toEqual([chat, file])
  // what lay on an employee no longer there went with them
  expect(sheetsStill(w, [chat, { kind: 'crew', id: 'gone' }, file])).toEqual([chat])
  expect(sheetsStill(w, [chat, { kind: 'image', key: 'k', image: { name: 'a.png', url: 'data:' } }])).toEqual([chat])
  expect(sheetsStill(w, [{ kind: 'chat', id: 'gone' }, file])).toEqual([])
})

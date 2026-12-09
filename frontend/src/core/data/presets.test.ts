import { describe, expect, it } from 'vitest'
import { effortsOf } from '../../crew'
import { blueprintList, hireList } from '../model'
import type { LocalSkills, World } from '../domain/types'
import { seedWorld } from './seed'
import { AIRPORT_BLUEPRINT, isLocked } from './presets'
import { OFFICIAL_SOURCE, sourceOfId } from '../domain/sources'
import { deleteSource, setLanguage } from '../domain/sim'

describe('presets', () => {
  const blueprints = (w: World) => Object.values(w.blueprints).filter((b) => sourceOfId(b.id) === OFFICIAL_SOURCE)

  it('are the official source\'s and the airport staff\'s, in the mock world in the language picked', () => {
    const w = seedWorld()
    expect(blueprints(w).map((b) => b.name).sort()).toEqual(['通才', '前端工程師', '後端工程師', '審查與測試', '介面設計工程師', '媒體設計師', '功能規劃', '研究員', '寫手', 'SRE 工程師', '通用工程師', 'Poteto'].sort())
    expect(w.blueprints['preset-airport'].name).toBe('機場服務人員')
    expect(w.sources[OFFICIAL_SOURCE]).toMatchObject({ kind: 'git', repo: 'https://github.com/yanun0323/Team-Work-Source', autoApply: true })
    expect(deleteSource(w, OFFICIAL_SOURCE)).toBe(false)
    setLanguage(w, 'en')
    expect(w.blueprints['team-work--product'].name).toBe('Feature Planner')
    expect(w.blueprints['team-work--product'].prompt).toContain("company's feature planner")
  })

  it('have every text in both languages', () => {
    const w = seedWorld()
    const zh = structuredClone(w)
    setLanguage(w, 'en')
    for (const [id, b] of Object.entries(w.blueprints)) {
      if (!isLocked(id)) continue
      expect(b.prompt).not.toMatch(/[\u4e00-\u9fff]/)
      expect(zh.blueprints[id].prompt).toMatch(/[\u4e00-\u9fff]/)
    }
  })

  it('keep read-only roles without the write tool', () => {
    const { blueprints: all } = seedWorld()
    for (const id of ['team-work--reviewer']) {
      expect(all[id].tools).not.toContain('writeFile')
      expect(all[id].prompt).toContain('不修改任何檔案')
    }
  })

  it('find skills in the agent folders', () => {
    const w = seedWorld()
    expect(w.blueprints[AIRPORT_BLUEPRINT].skills.map((p) => (p.source as LocalSkills).path)).toEqual(['~/.agents/', '~/.team-work/', '~/.codex/', '~/.claude/'])
    // the official source's read the agent folders and its own skills folder, never Codex's or Claude's, then repos
    for (const b of blueprints(w)) {
      const whole = b.id === 'team-work--matt-pocock' || b.id === 'team-work--poteto'
      const folders = b.skills.flatMap((p) => (p.sourceId === OFFICIAL_SOURCE ? [p.path] : w.sources[p.sourceId!].kind === 'local' ? [w.sources[p.sourceId!].path] : []))
      expect(folders).toEqual(whole ? ['~/.agents/', '~/.team-work/'] : ['~/.agents/', '~/.team-work/', 'skills'])
      const repos = b.skills.filter((p) => w.sources[p.sourceId!]?.kind === 'git' && p.sourceId !== OFFICIAL_SOURCE)
      expect(repos.length).toBeGreaterThan(0)
      for (const p of repos) expect(p.include === null).toBe(whole)
    }
  })

  it('keep the repos they read from GitHub as sources', () => {
    const w = seedWorld()
    const read = (id: string) => w.blueprints[id].skills.map((p) => ({ repo: w.sources[p.sourceId!]?.repo, ref: w.sources[p.sourceId!]?.ref, path: p.path }))
    expect(read('team-work--matt-pocock')[0]).toEqual({ repo: 'https://github.com/mattpocock/skills', ref: 'main', path: undefined })
    expect(read('team-work--poteto')[0]).toEqual({ repo: 'https://github.com/cursor/plugins', ref: 'main', path: 'pstack' })
    const kept = Object.keys(w.sources).length
    setLanguage(w, 'en')
    expect(Object.keys(w.sources)).toHaveLength(kept)
    expect(deleteSource(w, w.blueprints['team-work--poteto'].skills[0].sourceId!)).toBe(false)
  })

})

describe('own first', () => {
  it('lists the user\'s own, then the official source\'s, then the built-in ones', () => {
    const w = seedWorld()
    const ids = blueprintList(w).map((b) => b.id)
    const official = ids.filter((id) => sourceOfId(id) === OFFICIAL_SOURCE)
    expect(official).toHaveLength(12)
    expect(ids.findIndex((id) => sourceOfId(id) === OFFICIAL_SOURCE)).toBeGreaterThan(ids.findLastIndex((id) => !isLocked(id)))
    expect(ids.at(-1)).toBe(AIRPORT_BLUEPRINT)
    expect(hireList(w).map((b) => b.id)).toEqual(ids.slice(0, -1))
  })
})

describe('blueprintList', () => {
  it('lists blueprints in the order they were made, not by id text', () => {
    const bp = (id: string) => ({ id, name: id })
    const w = { blueprints: { 'bp12': bp('bp12'), 'bp9': bp('bp9') } } as unknown as World
    expect(blueprintList(w).map((x) => x.id)).toEqual(['bp9', 'bp12'])
  })

  it('lists a source\'s blueprints by the order their files give, then those giving none by name', () => {
    const bp = (id: string, name: string, order?: number) => ({ id, name, ...(order !== undefined && { order }) })
    const w = { blueprints: {
      'src-1--a': bp('src-1--a', 'Alpha'), 'src-1--b': bp('src-1--b', 'Beta', 2), 'src-1--c': bp('src-1--c', 'Gamma', -1),
      'src-1--d': bp('src-1--d', 'Delta'), 'src-1--e': bp('src-1--e', 'Echo', 0.5), 'bp1': bp('bp1', 'Mine', -9),
    } } as unknown as World
    expect(blueprintList(w).map((x) => x.id)).toEqual(['bp1', 'src-1--c', 'src-1--e', 'src-1--b', 'src-1--a', 'src-1--d'])
  })
})

describe('thinking levels', () => {
  it('are what the provider reports for the model, after default', () => {
    const w = seedWorld()
    expect(effortsOf(w, 'gemini-3-pro')).toEqual(['default', 'low', 'high'])
    expect(effortsOf(w, 'not-offered')).toEqual(['default'])
  })

  it('keep default once when an older file reports it among the levels', () => {
    const w = seedWorld()
    const p = Object.values(w.providers).find((p) => p.kind === 'compatible')!
    const model = p.models[0]
    p.thinking = { [model]: ['default', 'low', 'default'] }
    expect(effortsOf(w, model)).toEqual(['default', 'low'])
  })
})

it('offers fallback thinking levels only for compatible models without metadata', () => {
  const w = seedWorld()
  const p = Object.values(w.providers).find((p) => p.kind === 'compatible')!
  const model = p.models[0]
  for (const thinking of [undefined, {}, { [model]: [] }]) {
    p.thinking = thinking
    expect(effortsOf(w, model)).toEqual(['default', 'none', 'low', 'medium', 'high', 'xhigh', 'max'])
  }
  p.thinking = { [model]: ['low', 'high'] }
  expect(effortsOf(w, model)).toEqual(['default', 'low', 'high'])
  p.kind = 'anthropic'
  p.thinking = {}
  expect(effortsOf(w, model)).toEqual(['default'])
})

it('offers Gemini levels for key-paid Google models without metadata', () => {
  const w = seedWorld()
  const p = Object.values(w.providers).find((p) => p.kind === 'compatible')!
  const model = p.models[0]
  p.kind = 'google'
  p.auth = { kind: 'apiKey', keyHint: '1234' }
  p.thinking = {}
  expect(effortsOf(w, model)).toEqual(['default', 'none', 'minimal', 'low', 'medium', 'high', 'xhigh'])
  p.thinking = { [model]: ['low', 'high'] }
  expect(effortsOf(w, model)).toEqual(['default', 'low', 'high'])
})

it('offers OpenAI levels for key-paid OpenAI models without metadata', () => {
  const w = seedWorld()
  const p = Object.values(w.providers).find((p) => p.kind === 'compatible')!
  const model = p.models[0]
  p.kind = 'openai'
  p.auth = { kind: 'apiKey', keyHint: '1234' }
  p.thinking = {}
  expect(effortsOf(w, model)).toEqual(['default', 'none', 'minimal', 'low', 'medium', 'high', 'xhigh'])
  p.auth = { kind: 'subscription' }
  expect(effortsOf(w, model)).toEqual(['default'])
})

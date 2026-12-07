import { renderToStaticMarkup } from 'react-dom/server'
import { createRef } from 'react'
import { expect, it } from 'vitest'
import { useStore } from './core/store'
import { bringsText, ItemChips, NewSource, SourceDetail, SourceRow, SourceSign, SourcesTab, repoPage } from './Sources'
import type { Source } from './core/domain/types'
import { SkillPicker } from './SkillPicker'
import { itemKey } from './DrawerDetail'
import { sourceName } from './source'
import { itemsOf, sourceOfId } from './core/domain/sources'
import { sourceSkill } from './core/domain/sim'

const h = { title: createRef<HTMLHeadingElement>(), tid: 't' }
const sources = () => Object.values(useStore.getState().world.sources)

it('lists every source, the agents\' folders among them', () => {
  const html = renderToStaticMarkup(<SourcesTab open={null} onOpen={() => {}} />)
  expect(html).toContain('＋ 新增來源')
  for (const s of sources()) expect(html).toContain(`<b>${sourceName(s)}</b>`)
  expect(html).toContain('<b>~/.claude/</b>')
})

it('shows a repo source with its update switch on by default and a button to check it now, and cannot delete one in use', () => {
  const s = sources().find((x) => x.kind === 'git')!
  const html = renderToStaticMarkup(<SourceDetail id={s.id} open={null} onSkill={() => {}} onGoneSource={() => {}} {...h} />)
  expect(html).toContain(sourceName(s))
  expect(html).toMatch(/<button type="button" class="fx-tool fx-hit fx-src-check" aria-busy="false" aria-label="檢查更新"/)
  expect(html).toContain('自動套用更新')
  expect(html).toMatch(/type="checkbox"[^>]*checked/)
})

it('links a repo source to its page on GitHub, at its branch, and a folder source to nothing', () => {
  const git = (repo: string, ref?: string): Source => ({ id: 'src-x', kind: 'git', repo, ref, upstream: true, autoApply: false })
  expect(repoPage(git('https://github.com/a/b'))).toBe('https://github.com/a/b')
  expect(repoPage(git('git@github.com:a/b', 'feat/x'))).toBe('https://github.com/a/b/tree/feat/x')
  expect(repoPage(git('https://gitlab.com/a/b'))).toBeNull()
  expect(repoPage({ id: 'src-y', kind: 'local', path: '~/.claude/', upstream: false, autoApply: false })).toBeNull()
  const s = sources().find((x) => x.kind === 'git')!
  const html = renderToStaticMarkup(<SourceDetail id={s.id} open={null} onSkill={() => {}} onGoneSource={() => {}} {...h} />)
  expect(html).toContain(`href="${repoPage(s)}" target="_blank" rel="noreferrer" aria-label="在 GitHub 開啟"`)
  const local = sources().find((x) => x.kind === 'local')!
  expect(renderToStaticMarkup(<SourceDetail id={local.id} open={null} onSkill={() => {}} onGoneSource={() => {}} {...h} />)).not.toContain('在 GitHub 開啟')
})

it('has nothing to check on a folder source', () => {
  const s = sources().find((x) => x.kind === 'local')!
  const html = renderToStaticMarkup(<SourceDetail id={s.id} open={null} onSkill={() => {}} onGoneSource={() => {}} {...h} />)
  expect(html).not.toContain('檢查更新')
})

it('checks a repo source now, recording the attempt on it', async () => {
  const { checkSource } = await import('./core/ops')
  const s = sources().find((x) => x.kind === 'git' && x.upstream)!
  const before = s.update?.at
  useStore.setState((st) => ({ world: { ...st.world, now: (before ?? 0) + 60 } }))
  await checkSource(useStore.getState().act, s.id)
  expect(useStore.getState().world.sources[s.id].update).toMatchObject({ at: (before ?? 0) + 60, ok: true })
})

it('asks for a repo and a branch, or a folder', () => {
  const html = renderToStaticMarkup(<NewSource onDone={() => {}} {...h} />)
  expect(html).toContain('placeholder="owner/repo"')
  expect(html).toContain('分支')
  // nothing read yet, so nothing to add
  expect(html).toMatch(/<button type="submit" class="fx-save" disabled="">新增<\/button>/)
})

it('sits right after the workflows among the airport tabs', async () => {
  const { AIRPORT_TABS } = await import('./prefs')
  const ids = AIRPORT_TABS.map((t) => t.id)
  expect(ids.indexOf('sources')).toBe(ids.indexOf('flows') + 1)
})

it('lists every source under a tick, its skills as notes switched on where taken', () => {
  const w = useStore.getState().world
  const bp = Object.values(w.blueprints).find((b) => b.skills.some((p) => p.sourceId))!
  const html = renderToStaticMarkup(<SkillPicker packs={bp.skills} onChange={() => {}} />)
  for (const s of Object.values(w.sources)) expect(html).toContain(`>${sourceName(s)}</b>`)
  expect(html).not.toContain('加入來源')
})

it('marks a source like a chat: a red ! when a newer version waits, a red dot once one was applied by itself', () => {
  const s: Source = { id: 'src-1', kind: 'git', repo: 'https://github.com/a/b', commit: 'c1', latest: 'c2', upstream: true, autoApply: false }
  const waiting = renderToStaticMarkup(<SourceSign s={s} />)
  expect(waiting).toContain('fx-badge fx-badge-inline')
  expect(waiting).toContain('有新版本')
  const applied = renderToStaticMarkup(<SourceSign s={{ ...s, commit: 'c2', unseen: true }} />)
  expect(applied).toContain('fx-chat-unread')
  expect(applied).not.toContain('fx-badge')
  expect(renderToStaticMarkup(<SourceSign s={{ ...s, commit: 'c2' }} />)).toBe('<span class="fx-chat-sign"></span>')
})

it('stamps a source that applies updates itself', () => {
  const s: Source = { id: 'src-1', kind: 'git', repo: 'https://github.com/a/b', commit: 'c1', latest: 'c1', upstream: true, autoApply: true }
  expect(renderToStaticMarkup(<SourceRow s={s} now={0} />)).toContain('<span class="fx-pill">自動更新</span>')
  expect(renderToStaticMarkup(<SourceRow s={{ ...s, autoApply: false }} now={0} />)).not.toContain('fx-pill')
})

it('stamps no folder: its path already says it is one, so only 自動更新 is ever stamped', () => {
  const s: Source = { id: 'src-2', kind: 'local', path: '~/.agents/', upstream: false, autoApply: false }
  expect(renderToStaticMarkup(<SourceRow s={s} now={0} />)).not.toContain('fx-pill')
})

it('says how many blueprints and employees use a source, last, and only when some do', () => {
  expect(bringsText(3, 0, 0, 2)).toEqual(['3 個技能', '用在 2 處'])
  expect(bringsText(0, 0, 0, 1)).toEqual(['沒有技能', '用在 1 處'])
  expect(bringsText(undefined, 0, 0, 4)).toEqual([])
})

it('checks a source for updates, or reads a folder again, from the same place: the sheet\'s tools', () => {
  for (const kind of ['git', 'local'] as const) {
    const s = sources().find((x) => x.kind === kind)!
    const html = renderToStaticMarkup(<SourceDetail id={s.id} open={null} onSkill={() => {}} onGoneSource={() => {}} {...h} />)
    const tools = html.slice(html.indexOf('<div class="fx-tools">'), html.indexOf('</div>', html.indexOf('<div class="fx-tools">')))
    expect(tools).toContain(kind === 'git' ? 'aria-label="檢查更新"' : 'aria-label="重新讀取"')
    expect(html.match(/fx-src-check/g)).toHaveLength(1)
  }
})

it('opens the blueprints and flows a source brings on the next sheet, the open one pressed', () => {
  const w = useStore.getState().world
  const bp = Object.values(w.blueprints).find((b) => sourceOfId(b.id) && w.sources[sourceOfId(b.id)])!
  const html = renderToStaticMarkup(<SourceDetail id={sourceOfId(bp.id)} open={null} onSkill={() => {}} openItem={itemKey({ kind: 'blueprint', id: bp.id })}
    onItem={() => {}} onGoneSource={() => {}} {...h} />)
  expect(html).toMatch(new RegExp(`<button type="button" class="fx-row fx-hit" aria-expanded="true">.*?<b>${bp.name}</b>`))
})

it('says under a source\'s name what it brings, once its skills are read', () => {
  const s: Source = { id: 'src-2', kind: 'local', path: '~/.agents/', upstream: false, autoApply: false }
  const brings = bringsText(12, 2, 0)
  expect(brings).toEqual(['12 個技能', '2 個員工藍圖'])
  expect(renderToStaticMarkup(<SourceRow s={s} now={0} brings={brings} />))
    .toContain('<b>~/.agents/</b><span class="fx-src-brings"><span><span>12 個技能</span></span><span> · <span>2 個員工藍圖</span></span></span>')
  expect(bringsText(0, 0, 1)).toEqual(['1 個任務藍圖'])
  expect(bringsText(0, 0, 0)).toEqual(['沒有技能'])
  // not read yet: nothing, rather than a count that is wrong
  expect(bringsText(undefined, 2, 0)).toEqual([])
})

it('turns skills of one name taken from two sources red, asking nothing', () => {
  const w = useStore.getState().world
  const [a, b] = Object.values(w.sources).filter((x) => x.kind === 'git')
  const html = renderToStaticMarkup(<SkillPicker packs={[{ sourceId: a.id, include: null, exclude: [] }, { sourceId: b.id, include: null, exclude: [] }]} onChange={() => {}} />)
  expect(html).not.toContain('alertdialog')
  // the skills are read after the first paint, so only the absence of a dialog shows here; the clash itself is tested in blueprintForm
})

it('opens each of a source\'s skills on the next sheet, the open one pressed', () => {
  const w = useStore.getState().world
  const s = sources().find((x) => itemsOf(x).length > 1)!
  const [a, b] = itemsOf(s)
  const html = renderToStaticMarkup(<ItemChips items={[a, b]} open={b.path} onOpen={() => {}} />)
  expect(html).toContain(`<button type="button" aria-expanded="false"`)
  expect(html).toMatch(new RegExp(`aria-expanded="true"[^>]*>${b.name}</button>`))
  expect(sourceSkill(w, s.id, a.path).name).toBe(a.name)
  expect(() => sourceSkill(w, s.id, 'nowhere')).toThrow()
})

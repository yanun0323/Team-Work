// What the app itself writes in every language, and the airport staff's blueprint, shared with the backend. The
// official source's blueprints are downloaded by the backend; the simulator reads the copy of that source the
// backend's tests read instead, which only it carries. The world holds them all in the language picked, and they
// cannot be changed, only copied.

import { parse } from 'yaml'
import data from '../../../../backend/internal/usecase/presets.json'
import { MOCK } from '../mode'
import { OFFICIAL_SOURCE, sourceFor, sourceOfId } from '../domain/sources'
import type { Blueprint, Locale, Look, SkillPack, Tool, World } from '../domain/types'

/** Built-in blueprints have ids of this form; a copy gets an id of its own. */
export const isPreset = (id: string) => id.startsWith('preset-')

/** Whether a blueprint is kept by something other than the user, built in or read from a source: it cannot be changed, only copied. */
export const isLocked = (id: string) => isPreset(id) || sourceOfId(id) !== ''

/** The airport staff's blueprint: theirs alone, shown with the others but not hired from. */
export const AIRPORT_BLUEPRINT = 'preset-airport'

/** Sorts built-in blueprints by their place in the shared list; anything else comes before them. */
export const presetRank = (id: string) => data.blueprints.findIndex((p) => p.id === id)

/** A text a source's file writes: one for every language, or one for each language by its code. */
type SourcedText = string | Partial<Record<Locale, string>> | undefined

/** The text in a language, or else in English, or else the first one written. */
export const textIn = (t: SourcedText, language: Locale): string =>
  typeof t === 'string' ? t : t?.[language] ?? t?.en ?? Object.values(t ?? {})[0] ?? ''

type BlueprintFile = {
  name: SourcedText; prompt?: SourcedText; comment?: SourcedText; tools?: string[]; look?: Look; order?: number
  skills?: { repo?: string; ref?: string; path?: string; include?: string[]; exclude?: string[] }[]
}
// only the simulator has them: the app reads what the backend downloaded
const FILES: Record<string, string> = MOCK
  ? import.meta.glob<string>(['../../../../backend/internal/usecase/testdata/official/*/*.yaml', '../../../../backend/internal/usecase/testdata/official/commit'], { eager: true, query: '?raw', import: 'default' })
  : {}

/** The official source's files, by folder and name without the extension. */
const official = (folder: string) => Object.entries(FILES)
  .map(([path, text]) => ({ folder: path.split('/').at(-2), name: path.split('/').at(-1)!.replace(/\.yaml$/, ''), text }))
  .filter((f) => f.folder === folder)
  .sort((a, b) => a.name.localeCompare(b.name))

const officialBlueprints = official('blueprints').map((f) => ({ ...f, file: parse(f.text) as BlueprintFile }))

const officialId = (name: string) => `${OFFICIAL_SOURCE}--${name}`

const TOOL_OF: Record<string, Tool> = { read_file: 'readFile', write_file: 'writeFile', web_search: 'webSearch', run_command: 'runCommand' }

/** Every world keeps the official source, applying its updates by itself; it cannot be removed. */
function officialSource(w: World) {
  const commit = (Object.entries(FILES).find(([path]) => path.endsWith('/official/commit'))?.[1] ?? '').trim().slice(0, 7)
  w.sources[OFFICIAL_SOURCE] ??= {
    id: OFFICIAL_SOURCE, kind: 'git', repo: 'https://github.com/yanun0323/Team-Work-Source', ref: '', commit, latest: commit,
    upstream: true, autoApply: true,
  }
}

/**
 * Puts the airport staff's blueprint and what the official source brings into the world in its language. A blueprint's folders and repos are kept as sources, like ones the user added.
 */
export function installPresets(w: World) {
  const language = w.language
  w.sources ??= {}
  officialSource(w)
  for (const b of data.blueprints) {
    w.blueprints[b.id] = {
      id: b.id, name: b.name[language], prompt: b.prompt[language], comment: '', source: { kind: 'preset' },
      tools: b.tools as Tool[], look: b.look as Look,
      skills: data.skillFolders.map((path) => ({ source: { kind: 'local', path }, include: null, exclude: [] })),
    } satisfies Blueprint
  }
  for (const { name, text, file: f } of officialBlueprints) {
    w.blueprints[officialId(name)] = {
      id: officialId(name), name: textIn(f.name, language), prompt: textIn(f.prompt, language).trim(), comment: textIn(f.comment, language).trim(),
      source: { kind: 'yaml', text }, tools: (f.tools ?? []).map((t) => TOOL_OF[t] ?? (t as Tool)), look: f.look as Look,
      skills: (f.skills ?? []).map((p): SkillPack => {
        const picks = { include: p.include ?? null, exclude: p.exclude ?? [] }
        if (p.repo) return { sourceId: sourceFor(w, 'git', p.repo, p.ref ?? '').id, ...(p.path && { path: p.path }), ...picks }
        if (p.path?.startsWith('~') || p.path?.startsWith('/')) return { sourceId: sourceFor(w, 'local', p.path).id, ...picks }
        return { sourceId: OFFICIAL_SOURCE, ...(p.path && { path: p.path }), ...picks }
      }),
      ...(typeof f.order === 'number' && { order: f.order }),
    } satisfies Blueprint
  }
}

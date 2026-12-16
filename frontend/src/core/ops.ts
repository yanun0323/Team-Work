// What the user can do to the world. Every function has the simulator's signature, so a screen calls
// `act((x) => deleteChat(x, id))` the same way in both modes: under `make dev-mock` it runs the simulator, and
// otherwise it asks the backend, and the answer comes back as a change to the world.

import { localRequest, request } from './backend'
import { apiBase, remoteIsland } from './island'
import { tr } from './i18n'
import { seedWorld } from './data/seed'
import * as sim from './domain/sim'
import type { Attachment, Blueprint, Chat, Source, SourceChanges, SourceItem, SourcePreview, Effort, FileInfo, Locale, Look, MemoryEntry, Replica, SkillInfo, SkillText, Team, World } from './domain/types'
import { MOCK } from './mode'
import { usePrefs } from '../prefs'
import { markSeen } from './seen'

/** Reports a request that failed; the store shows it. Set once at start. */
let onFailure: (message: string) => void = () => {}
export const setFailureHandler = (fn: (message: string) => void) => { onFailure = fn }

/** Sends a request whose outcome the screen does not wait on. */
function fire_(method: string, path: string, body?: unknown) {
  request(method, path, body).catch((e: Error) => onFailure(e.message))
}

/** Sends a request a form waits on, staying open if it fails. */
export async function attempt<T>(work: () => Promise<T>): Promise<T | undefined> {
  try {
    return await work()
  } catch (e) {
    onFailure((e as Error).message)
    return undefined
  }
}

type Sim = typeof sim

const pick = <K extends keyof Sim>(name: K, real: (...args: never[]) => unknown) => (MOCK ? sim[name] : real) as Sim[K]

/** The sample world is written in each language, so under `make dev-mock` a new language starts it again in that one. */
export const setLanguage = MOCK
  ? (w: World, language: Locale) => { if (w.language !== language) Object.assign(w, seedWorld(language)) }
  : (w: World, language: Locale) => {
    // the language belongs to this computer; on another island its world says the other's, so the screen follows here
    if (remoteIsland()) w.language = language
    localRequest('PUT', '/settings/language', { language }).catch((e: Error) => onFailure(e.message))
  }

/** Runs a simulator call in the world and hands back a copy of what it returned, or its refusal. */
function simulate<T>(act: (fn: (w: World) => void) => void, fn: (w: World) => T): Promise<T> {
  let out: { ok: T } | { error: Error } | undefined
  act((w) => {
    try {
      const r = fn(w)
      // a copy, so what it hands back is not the world's; nothing (undefined) has no JSON to copy through
      out = { ok: r === undefined ? r : JSON.parse(JSON.stringify(r)) as T }
    } catch (e) { out = { error: e as Error } }
  })
  if (!out) return Promise.reject(new Error('simulate'))
  return 'error' in out ? Promise.reject(out.error) : Promise.resolve(out.ok)
}

// ---------- chats ----------

type ChatAct = (fn: (w: World) => void) => void

// A 204 response has no body. Return a positive acknowledgement so the draft can distinguish it from failure.
export function sayInChat(act: ChatAct, id: string, text: string, images: Attachment[] = [], files: Attachment[] = [], mentions: string[] = []) {
  return attempt(async () => {
    if (MOCK) act((w) => sim.sayInChat(w, id, text, images, files, mentions))
    else await request('POST', `/chats/${id}/say`, { text, images, files, mentions })
    return true
  })
}
export const setChatChair = pick('setChatChair', (_w: World, id: string, replicaId: string) => fire_('PATCH', `/chats/${id}/chair`, { replicaId }))
export const setChatMind = pick('setChatMind', (_w: World, id: string, model: string, effort: string) => fire_('PATCH', `/chats/${id}/mind`, { model, effort }))
export const renameChat = pick('renameChat', (_w: World, id: string, title: string) => fire_('PATCH', `/chats/${id}/title`, { title }))
export const pinChat = pick('pinChat', (_w: World, id: string, pinned: boolean) => fire_('PATCH', `/chats/${id}/pin`, { pinned }))
export function rewindChat(act: ChatAct, id: string, index: number, version?: string) {
  return attempt(async () => {
    if (MOCK) act((w) => sim.rewindChat(w, id, index))
    else await request('POST', `/chats/${id}/rewind`, { index, version })
    return true
  })
}
export const resolveChatChange = pick('resolveChatChange', (_w: World, id: string, approve: boolean) => fire_('POST', `/chats/${id}/change`, { approve }))
export const retryChat = pick('retryChat', (_w: World, id: string) => fire_('POST', `/chats/${id}/retry`))
export const stopChat = pick('stopChat', (_w: World, id: string) => fire_('POST', `/chats/${id}/stop`))
export const steerChat = pick('steerChat', (_w: World, id: string, queued: string) => fire_('POST', `/chats/${id}/queue/${queued}/steer`))
export function unqueueChat(act: ChatAct, id: string, queued: string) {
  return attempt(async () => {
    if (MOCK) act((w) => sim.unqueueChat(w, id, queued))
    else await request('DELETE', `/chats/${id}/queue/${queued}`)
    return true
  })
}
// A visitor only looks: unread marks are left for the island's own user (the island ignores them from visitors too).
// A ghost company's chat is the user's own reading, though: it is kept read on this computer, and said so to the
// company's computer, which clears its own mark only for a computer it lets operate there.
export const readChat = pick('readChat', (w: World, id: string) => {
  const island = remoteIsland()
  const chat = w.chats[id]
  const query = new URLSearchParams()
  if (island) {
    if (!island.ghost || !chat) return
    markSeen(island.id, chat)
    chat.unread = false
    query.set('mine', '1')
  }
  if (chat?.history?.version) query.set('version', chat.history.version)
  fire_('POST', `/chats/${id}/read${query.size ? `?${query}` : ''}`)
})
export const skipChatQuestion = pick('skipChatQuestion', (_w: World, id: string) => fire_('POST', `/chats/${id}/question/skip`))
export const deleteChat = pick('deleteChat', (_w: World, id: string) => fire_('DELETE', `/chats/${id}`))

/** Starts a chat with its first message. Its sheet waits for this, to go on as that chat. */
export function startChat(act: ChatAct, input: sim.NewChat): Promise<Chat | undefined> {
  return attempt(() => MOCK ? simulate(act, (w) => sim.createChat(w, input)) : request<Chat>('POST', '/chats?chats=paged', input))
}

export function startAirportChat(act: ChatAct, input: sim.NewAirportChat): Promise<Chat | undefined> {
  return attempt(() => MOCK ? simulate(act, (w) => sim.createAirportChat(w, input)) : request<Chat>('POST', '/airport/chats?chats=paged', input))
}

/** Copies a chat up to a message, for an employee of the company to go on with. The answer can arrive ahead of the change to the world, and the copy opens at once. */
export async function handOffChat(act: (fn: (w: World) => void) => void, id: string, index: number, replicaId: string, version?: string): Promise<Chat | undefined> {
  if (MOCK) {
    let made: Chat | undefined
    act((w) => { const fork = sim.handOffChat(w, id, index, replicaId); made = fork && JSON.parse(JSON.stringify(fork)) as Chat })
    return made
  }
  const made = await attempt(() => request<Chat>('POST', `/chats/${id}/handoff?chats=paged`, { index, replicaId, version }))
  if (made) act((w) => { w.chats[made.id] ??= made })
  return made
}

/** The skills "$" offers in a chat with this employee. */
export const replicaSkills = (w: World, replicaId: string, signal?: AbortSignal) => (MOCK
  ? Promise.resolve(sim.replicaSkills(w, replicaId))
  : request<SkillInfo[]>('GET', `/replicas/${replicaId}/skills`, undefined, signal))

/** The skills "$" offers in a chat with the airport staff. */
export const airportSkills = (w: World, signal?: AbortSignal) => (MOCK
  ? Promise.resolve(sim.airportSkills(w))
  : request<SkillInfo[]>('GET', '/airport/skills', undefined, signal))

/** The skills each pack of a blueprint brings, in the order of its packs; null for one that cannot be read. */
export const blueprintSkills = (w: World, id: string, signal?: AbortSignal) => (MOCK
  ? Promise.resolve(sim.blueprintSkills(w, id))
  : request<(string[] | null)[]>('GET', `/blueprints/${id}/skills`, undefined, signal))

/** Where "#" paths are, by the API: a company's folder, or with no company the user's home folder, as at the airport. */
const mentionBase = (teamId: string) => (teamId ? `/teams/${teamId}` : '/airport')

/** The files and folders "#" offers from a company's folder, or from home at the airport. */
export const searchFiles = (teamId: string, query: string, signal?: AbortSignal) => (MOCK
  ? Promise.resolve(sim.searchFiles(query))
  : request<FileInfo[]>('GET', `${mentionBase(teamId)}/files?q=${encodeURIComponent(query)}`, undefined, signal))

/** Whether a company's folder has changes not committed. */
export const hasUncommitted = (teamId: string) => (MOCK
  ? Promise.resolve(false)
  : request<{ uncommitted: boolean }>('GET', `/teams/${teamId}/uncommitted`).then((r) => r.uncommitted))

/** Hides a blueprint from every list to pick from and from employees' tools, or shows it again. */
export const hideBlueprint = MOCK
  ? (_w: World, id: string, hidden: boolean) => usePrefs.setState((p) => ({ hiddenBlueprints: [...p.hiddenBlueprints.filter((x) => x !== id), ...(hidden ? [id] : [])] }))
  : (_w: World, id: string, hidden: boolean) => fire_('PUT', `/blueprints/${id}/hidden`, { hidden })

// ---------- companies ----------

type TeamEdit = Partial<Pick<Team, 'name' | 'prompt' | 'targetBranch' | 'settings'>>

const SEND_AFTER = 400
const edits = new Map<string, { timer: number; patch: TeamEdit }>()

/** A company with typing not sent yet; what the backend says about it meanwhile is older than the screen. */
export const editing = (id: string) => edits.has(id)

/** Change a company. The screen follows at once; the backend gets it when the typing pauses. */
/** Reread the company's AGENTS.md, which can change outside the app. Quiet: nobody asked, and the next run reads it anyway. */
export function refreshPrompt(id: string) {
  if (!MOCK) void request('POST', `/teams/${id}/prompt/refresh`).catch(() => {})
}

export function editTeam(w: World, id: string, patch: TeamEdit) {
  const team = w.teams[id]
  if (!team) return
  Object.assign(team, patch)
  if (MOCK) return
  const pending = edits.get(id)
  if (pending) window.clearTimeout(pending.timer)
  const merged = { ...pending?.patch, ...patch }
  const timer = window.setTimeout(() => {
    edits.delete(id)
    fire_('PATCH', `/teams/${id}`, merged)
  }, SEND_AFTER)
  edits.set(id, { timer, patch: merged })
}

/** Why something that opens a window on the computer running the backend is off on another island. */
export const remoteWindowReason = () => tr('這會在對方電腦上打開視窗，這裡不能用')

/** Shows a company's folder in Finder, or a folder in it; with no company, one at home. The prototype has no folders to show. */
export const openFolder = (id: string, path = '') => {
  if (remoteIsland()) return onFailure(remoteWindowReason())
  if (!MOCK) fire_('POST', `${mentionBase(id)}/open-folder${path ? `?path=${encodeURIComponent(path)}` : ''}`)
}

/** The prototype's notes, kept until the page reloads. */
const mockNotes = new Map<string, string>()

/** A company's notes, the Markdown in its folder's .team-work/NOTES.md, as they are now. */
export const readNotes = (teamId: string, signal?: AbortSignal) => (MOCK
  ? Promise.resolve(mockNotes.get(teamId) ?? '')
  : request<{ text: string }>('GET', `/teams/${teamId}/notes`, undefined, signal).then((r) => r.text))

export const saveNotes = (teamId: string, text: string) => (MOCK
  ? Promise.resolve(void mockNotes.set(teamId, text))
  : request('PUT', `/teams/${teamId}/notes`, { text }).then(() => {}))

/** A text file in a company's folder, or at home with no company, as it is now. */
export const readProjectFile = (teamId: string, path: string, signal?: AbortSignal) => (MOCK
  ? Promise.resolve().then(() => sim.projectFile(path))
  : request<{ text: string }>('GET', `${mentionBase(teamId)}/file?path=${encodeURIComponent(path)}`, undefined, signal).then((r) => r.text))

/** One thing in a folder of a company's project, as the file browser lists it. */
export interface TreeEntry { name: string; path: string; kind: 'dir' | 'file'; /** git's ignore rules leave it out */ ignored?: boolean }

const projectBase = (teamId: string) => `/teams/${encodeURIComponent(teamId)}`

/**
 * Under `make dev-mock` the file browser shows the simulator's sample project, and what is saved stays in the browser,
 * by company and path. Tests drive the real requests with a fake fetch, so there it is off.
 */
const SAMPLE_PROJECT = import.meta.env.MODE === 'mock'
const mockSaved = new Map<string, string>()

/** One level of a folder in a company's project ('' is the project itself), straight from disk; at most 5000 entries. */
export const listProjectTree = (teamId: string, path: string, signal?: AbortSignal) => (SAMPLE_PROJECT
  ? Promise.resolve().then(() => sim.projectTree(path))
  : request<{ entries: TreeEntry[] | null; truncated: boolean }>('GET', `${projectBase(teamId)}/tree?path=${encodeURIComponent(path)}`, undefined, signal)
    .then((r) => ({ entries: r.entries ?? [], truncated: r.truncated })))

/** A text file in a company's project to edit, with the fingerprint (sha256) of its content to save against. */
export const openProjectFile = (teamId: string, path: string, signal?: AbortSignal) => (SAMPLE_PROJECT
  ? Promise.resolve().then(() => ({ text: mockSaved.get(`${teamId}/${path}`) ?? sim.projectFile(path), hash: 'mock' }))
  : request<{ text: string; hash: string }>('GET', `${projectBase(teamId)}/file?path=${encodeURIComponent(path)}`, undefined, signal))

/** Writes a text file in a company's project, only if it still has the content `hash` was taken of; answers the new hash. */
export const saveProjectFile = (teamId: string, path: string, text: string, hash: string) => (SAMPLE_PROJECT
  ? Promise.resolve(void mockSaved.set(`${teamId}/${path}`, text)).then(() => 'mock')
  : request<{ hash: string }>('PUT', `${projectBase(teamId)}/file`, { path, text, hash }).then((r) => r.hash))

/** Whether files and folders can be made, renamed and put in the Trash: not in the sample project, which is not on disk. */
export const CHANGES_FILES = !SAMPLE_PROJECT

/** Makes an empty file or folder in a folder of a company's project ('' is the project itself), never over another. */
export const createProjectEntry = (teamId: string, parent: string, name: string, kind: 'file' | 'dir') =>
  request<TreeEntry>('POST', `${projectBase(teamId)}/tree`, { parent, name, kind })

/** Gives a file or folder in a company's project a new name in the same folder, never over another. */
export const renameProjectEntry = (teamId: string, path: string, name: string) =>
  request<TreeEntry>('PATCH', `${projectBase(teamId)}/tree`, { path, name })

/** Moves a file or folder in a company's project to the Trash of the computer it is on. */
export const trashProjectEntry = (teamId: string, path: string) =>
  request('DELETE', `${projectBase(teamId)}/tree?path=${encodeURIComponent(path)}`)

/** Where an `<img>` loads a picture in a company's folder, or at home with no company, as it is now. */
export const projectImageUrl = (teamId: string, path: string) => `${apiBase()}${mentionBase(teamId)}/image?path=${encodeURIComponent(path)}`

/** A skill "$" names in a chat: from the first of its people who has it, the chair first. */
export const readChatSkill = (w: World, chatId: string, name: string, signal?: AbortSignal) => (MOCK
  ? Promise.resolve().then(() => sim.chatSkill(w, chatId, name))
  : request<SkillText>('GET', `/chats/${chatId}/skill?name=${encodeURIComponent(name)}`, undefined, signal))

/**
 * Closes a company, waited on so the sheet stays open with what went wrong. Those of its own employees in `keep` move to
 * the staffing agency as someone new with their own memory; the rest go with it. None kept sends no `keep`.
 */
export const deleteTeam = (act: (fn: (w: World) => void) => void, id: string, keep: string[] = [], opts = { removeFiles: false }): Promise<void> => (MOCK
  ? simulate(act, (w) => { sim.deleteTeam(w, id, keep, opts) })
  : request<void>('DELETE', `/teams/${encodeURIComponent(id)}${keep.length ? `?${keep.map((k) => `keep=${encodeURIComponent(k)}`).join('&')}` : ''}`))

// ---------- employees ----------

export const hire = pick('hire', (_w: World, teamId: string, blueprintId: string, name: string, look: Look | undefined, mind: { model?: string; effort?: Effort } = {},
  custom?: sim.OwnSettings, copyOf?: string) => fire_('POST', '/replicas', { teamId, blueprintId, name, look, ...mind, custom, copyOf }))
export const fire = pick('fire', (_w: World, id: string) => fire_('DELETE', `/replicas/${id}`))

// ---------- the staffing agency ----------
// These are waited on, so the sheet stays open with what went wrong; each is all or nothing.

/** Lets an employee go. */
export const fireNow = (act: (fn: (w: World) => void) => void, id: string): Promise<void> => (MOCK
  ? simulate(act, (w) => { sim.fire(w, id) })
  : request('DELETE', `/replicas/${encodeURIComponent(id)}`))

/**
 * Moves an employee between a company and the staffing agency. Into the agency they stay who they are; out of it, who
 * arrives is someone new, keeping their own memory but not their chats.
 */
export const moveReplica = (act: (fn: (w: World) => void) => void, id: string, to: string): Promise<Replica> => (MOCK
  ? simulate(act, (w) => sim.moveReplica(w, id, to))
  : request<Replica>('POST', `/replicas/${encodeURIComponent(id)}/move`, { to }))

/** One place an employee's skills come from, as the computer they are copied from reads it. */
export interface CopyPack {
  kind: 'git' | 'local' | 'missing'
  repo?: string
  ref?: string
  path?: string
  /** The skills there; null when that computer could not read them. */
  skills: string[] | null
}

/** What copying an employee from a paired computer would give here; models and thinking are this computer's. */
export interface CopyPreview {
  name: string
  look: Look
  model: string
  effort: Effort
  blueprint: { presetId?: string; name: string; prompt: string; tools: string[] }
  packs: CopyPack[]
  models: string[]
  thinking: Record<string, Effort[]>
  modelOk: boolean
  effortOk: boolean
  presetOk: boolean
}

export type SkillCopy = 'source' | 'files'

const peerEmployee = (peer: string, id: string) => `/towers/peers/${encodeURIComponent(peer)}/employees/${encodeURIComponent(id)}`

/** Reads an employee of paired computer `peer` to copy, through this computer. */
export const previewCopy = (peer: string, id: string, signal?: AbortSignal) =>
  localRequest<CopyPreview>('GET', peerEmployee(peer, id), undefined, signal)

/**
 * Copies an employee of paired computer `peer` to this computer's staffing agency. `key` is the action's own, kept
 * across retries, so one that did go through is not copied twice. `missing` are folders there to pick again here.
 */
export const copyReplica = (peer: string, id: string, o: { skills: SkillCopy; model: string; effort: Effort }, key: string) =>
  localRequest<{ replica: Replica; missing: string[] }>('POST', `${peerEmployee(peer, id)}/copy`, o, undefined, key)

/** Change an employee; `custom` gives them settings of their own, and without it `blueprintId` is what they work by. */
export function updateReplica(w: World, id: string, p: Pick<Replica, 'name' | 'blueprintId' | 'model' | 'effort' | 'look'>, custom?: sim.OwnSettings) {
  if (!MOCK) return fire_('PATCH', `/replicas/${id}`, { ...p, custom })
  sim.updateReplica(w, id, p, custom)
}

function saveMemory(w: World, id: string, memory: MemoryEntry[]) {
  if (!MOCK) return fire_('PATCH', `/replicas/${id}`, { memory })
  if (w.replicas[id]) w.replicas[id].memory = memory
}

/** Corrects a note. Built from the world at the moment of saving, so notes written while editing stay. */
export function editMemory(w: World, id: string, memoryId: string, text: string) {
  const at = MOCK ? w.now : Date.now() / 1000
  saveMemory(w, id, (w.replicas[id]?.memory ?? []).map((m) => (m.id === memoryId ? { ...m, text, source: 'user' as const, at } : m)))
}

export function deleteMemory(w: World, id: string, memoryId: string) {
  saveMemory(w, id, (w.replicas[id]?.memory ?? []).filter((m) => m.id !== memoryId))
}

const teamMemory = (teamId: string, id?: string) =>
  `/teams/${encodeURIComponent(teamId)}/memory${id ? `/${encodeURIComponent(id)}` : ''}`

/** Writes a note into a company's memory, as the user's; waited on, so a form can stay open when it fails. */
export const addTeamMemory = (act: (fn: (w: World) => void) => void, teamId: string, text: string): Promise<MemoryEntry> => (MOCK
  ? simulate(act, (w) => sim.addTeamMemory(w, teamId, text))
  : request<MemoryEntry>('POST', teamMemory(teamId), { text }))

/** Corrects a company's note; it becomes the user's. */
export const editTeamMemory = (act: (fn: (w: World) => void) => void, teamId: string, id: string, text: string): Promise<MemoryEntry> => (MOCK
  ? simulate(act, (w) => sim.editTeamMemory(w, teamId, id, text))
  : request<MemoryEntry>('PATCH', teamMemory(teamId, id), { text }))

export const deleteTeamMemory = (act: (fn: (w: World) => void) => void, teamId: string, id: string): Promise<unknown> => (MOCK
  ? simulate(act, (w) => { sim.deleteTeamMemory(w, teamId, id); return null })
  : request('DELETE', teamMemory(teamId, id)))

// ---------- blueprints ----------

/** Delete a blueprint; the employees made from it move to blueprint `to` first. */
export const deleteBlueprint = pick('deleteBlueprint', (_w: World, id: string, to?: string) =>
  fire_('DELETE', `/blueprints/${id}${to ? `?to=${encodeURIComponent(to)}` : ''}`))

/** Save a blueprint (`id` null makes a new one). One from a repo is moved to that repo's newest version. */
export function saveBlueprint(w: World, id: string | null, make: (key: string, prev: Blueprint | undefined) => Blueprint) {
  if (MOCK) {
    if (id && !w.blueprints[id]) return
    const key = id ?? `bp${++w.seq}`
    w.blueprints[key] = make(key, w.blueprints[key])
    sim.adoptSources(w)
    return
  }
  const body = make(id ?? '', id ? w.blueprints[id] : undefined)
  void attempt(async () => {
    const saved = id ? (await request('PUT', `/blueprints/${id}`, body), id) : (await request<Blueprint>('POST', '/blueprints', body)).id
    if (sim.gitSources(body).some((s) => !s.commit)) await request('POST', `/blueprints/${saved}/update`)
  })
}

// ---------- sources ----------

/**
 * Keeps a repo at a branch, or a folder, as a source, or finds the one kept; a new repo is read at its newest
 * version. `act` changes the simulator's world, as the store's does.
 */
export function addSource(act: (fn: (w: World) => void) => void, kind: Source['kind'], where: string, ref = '', commit = ''): Promise<Source> {
  if (!MOCK) return request<Source>('POST', '/sources', kind === 'git' ? { kind, repo: where, ref, commit } : { kind, path: where })
  let made: Source | undefined
  act((x) => { made = { ...sim.addSource(x, kind, where, ref) } })
  return made ? Promise.resolve(made) : Promise.reject(new Error('add source'))
}

/** What a source would bring before it is kept: a repo's newest version and its skills there. */
export const previewSource = (kind: Source['kind'], where: string, ref = '', signal?: AbortSignal) => (MOCK
  ? new Promise<SourcePreview>((done) => setTimeout(() => done(sim.previewSource(kind, where, ref)), 400))
  : request<SourcePreview>('POST', '/sources/preview', kind === 'git' ? { kind, repo: where, ref } : { kind, path: where }, signal))

/** The skills a source has, at the version in use. */
export const sourceItems = (w: World, id: string, signal?: AbortSignal) => (MOCK
  ? Promise.resolve(w.sources[id] ? sim.itemsOf(w.sources[id]) : [])
  : request<SourceItem[]>('GET', `/sources/${id}/items`, undefined, signal))

/** One of a source's skills, by its path among the source's items, at the version in use. */
export const readSourceSkill = (w: World, id: string, path: string, signal?: AbortSignal) => (MOCK
  ? Promise.resolve().then(() => sim.sourceSkill(w, id, path))
  : request<SkillText>('GET', `/sources/${id}/skill?path=${encodeURIComponent(path)}`, undefined, signal))

/** The blueprint files of a source that could not be read, and why. */
export const sourceProblems = (id: string, signal?: AbortSignal) => (MOCK
  ? Promise.resolve<string[]>([])
  : request<string[]>('GET', `/sources/${id}/problems`, undefined, signal))

/** What putting a source's newest version in use would change, and whom. */
export const sourceChanges = (w: World, id: string, signal?: AbortSignal) => (MOCK
  ? Promise.resolve(sim.sourceChanges(w, id))
  : request<SourceChanges>('GET', `/sources/${id}/changes`, undefined, signal))

/** Asks a repo source's upstream for its newest version now; settles once the check is recorded on the source. */
export function checkSource(act: (fn: (w: World) => void) => void, id: string): Promise<void> {
  if (!MOCK) return request('POST', `/sources/${id}/check`).then(() => undefined)
  act((x) => sim.checkSource(x, id))
  return Promise.resolve()
}

export const applySource = pick('applySource', (_w: World, id: string) => fire_('POST', `/sources/${id}/apply`))
export const seeSource = pick('seeSource', (_w: World, id: string) => { if (!remoteIsland()) fire_('POST', `/sources/${id}/seen`) })
export const setSourceAutoApply = pick('setSourceAutoApply', (_w: World, id: string, on: boolean) => fire_('PUT', `/sources/${id}/auto-apply`, { on }))
export const deleteSource = pick('deleteSource', (_w: World, id: string) => fire_('DELETE', `/sources/${id}`))

// ---------- model providers ----------

export const deleteProvider = pick('deleteProvider', (_w: World, id: string) => fire_('DELETE', `/providers/${id}`))

export const setModelsHidden = pick('setModelsHidden', (_w: World, id: string, models: string[], hidden: boolean) =>
  fire_('PUT', `/providers/${id}/hidden`, { models, hidden }))

export const startLogin = (id: string, method?: 'browser' | 'device') => request('POST', `/providers/${id}/login`, { method })
export const pasteLogin = (id: string, value: string) => request('POST', `/providers/${id}/login/paste`, { value })
export const cancelLogin = (id: string) => request('DELETE', `/providers/${id}/login`)
export const logout = (id: string) => request('POST', `/providers/${id}/logout`)
/**
 * Moves everyone on model `from` to `to`, all or none, in every company and the staffing agency, and says how many
 * moved. Without `effort` each keeps their own level while `to` takes it.
 */
export const replaceModel = (act: (fn: (w: World) => void) => void, from: string, to: string, effort?: string): Promise<number> => (MOCK
  // crew.ts reaches back here through the store, so it is read once the modules are all in
  ? import('../crew').then(({ swapPlan }) => simulate(act, (w) => {
    const plan = swapPlan(w, from, to, effort)
    for (const { r, effort: level } of plan) Object.assign(w.replicas[r.id], { model: to, effort: level })
    return plan.length
  }))
  : request<{ changed: number }>('POST', '/replicas/replace-model', { from, to, effort }).then((r) => r.changed))
/** Asks a provider for its models now; settles once the answer is in the world. */
export const refreshModels = (id: string): Promise<void> => (MOCK ? Promise.resolve() : request('POST', `/providers/${id}/models`).then(() => undefined))
/** A list of models is being opened: providers not asked for a while are asked again, in the background. */
export const refreshStaleModels = () => { if (!MOCK) request('POST', '/models/stale').catch(() => {}) }

// ---------- the repo of a new company ----------

export const branchesOf = (folder: string, signal: AbortSignal) =>
  request<{ branches: string[]; repo: boolean }>('GET', `/branches?folder=${encodeURIComponent(folder)}`, undefined, signal)

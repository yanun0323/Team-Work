// Fake runtime: the sample world the screens run on under `make dev-mock`, playing the backend's part. Every function
// mutates the world in place (the store wraps calls in immer), so tests can use plain objects.

import { mockText } from '../data/mockText'
import { installPresets } from '../data/presets'
import { between, chance, hex, pick, uid } from './rng'
import { adoptSources, covers, itemsOf } from './sources'
import { mockGrowLandmarks } from '../landmarks'
import { STAFFING_ID, worksIn } from './types'
import type {
  Chat, Look,
  Attachment, Blueprint, GitSource, Locale, MemoryEntry, MemorySource, ModelProvider, ProviderAuth, Replica, Team, World,
  FileInfo, SkillInfo, SkillText,
} from './types'

export * from './sources'

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v))

/** The sample world's own words, in its language: what the simulator writes that no key translates. {holes} take args. */
const say2 = (w: World, zh: string, en: string, args?: Record<string, string>) =>
  mockText(w.language, zh, en).replace(/\{(\w+)\}/g, (hole, k: string) => args?.[k] ?? hole)

/**
 * Keeps a note as the backend's remember does: by default in the memory of the company the chat is in, `teamId`, the
 * employee's own company unless said, or with `mine` in their own memory, which goes with them to every company. A text
 * the list already has is not kept twice.
 */
export function remember(w: World, replicaId: string | null, text: string, source: MemorySource, mine = false, teamId?: string) {
  const r = replicaId ? w.replicas[replicaId] : undefined
  if (!r) return false
  const team = mine ? undefined : w.teams[teamId ?? r.teamId]
  const list = team ? team.memory : r.memory
  if (list.some((m) => m.text === text)) return false
  list.unshift({ id: uid(w, 'mem'), text, source, at: w.now, createdAt: w.now, ...(team ? { by: r.id } : {}) })
  return true
}

function teamNote(w: World, teamId: string, id: string) {
  const team = w.teams[teamId]
  if (!team) throw new Error(`找不到公司`)
  const i = team.memory.findIndex((m) => m.id === id)
  if (i < 0) throw new Error(`找不到這則記憶`)
  return { team, i }
}

const noteText = (text: string) => {
  const t = text.trim()
  if (!t) throw new Error(`記憶不能是空白`)
  return t
}

/** The user writes a note into a company's memory, as POST /teams/:id/memory. */
export function addTeamMemory(w: World, teamId: string, text: string): MemoryEntry {
  const team = w.teams[teamId]
  if (!team) throw new Error(`找不到公司`)
  const note: MemoryEntry = { id: uid(w, 'mem'), text: noteText(text), source: 'user', at: w.now, createdAt: w.now }
  team.memory.unshift(note)
  return note
}

/** The user corrects a company's note, as PATCH /teams/:id/memory/:mid: it becomes theirs. */
export function editTeamMemory(w: World, teamId: string, id: string, text: string): MemoryEntry {
  const t = noteText(text)
  const { team, i } = teamNote(w, teamId, id)
  const prev = team.memory[i]
  const { by: _by, ...rest } = prev
  team.memory[i] = { ...rest, text: t, source: 'user', createdAt: prev.createdAt ?? prev.at, at: w.now }
  return team.memory[i]
}

/** The user removes a company's note, as DELETE /teams/:id/memory/:mid. */
export function deleteTeamMemory(w: World, teamId: string, id: string) {
  const { team, i } = teamNote(w, teamId, id)
  team.memory.splice(i, 1)
}

/** Employees at work now: writing a chat reply, by the company each writes in ('' at the airport). */
export function busyReplicas(w: World): Map<string, string> {
  const busy = new Map<string, string>()
  for (const c of Object.values(w.chats)) if (c.replyAt !== undefined) busy.set(c.speaker ?? c.replicaId, c.teamId)
  return busy
}

/** Seconds the employee takes to write back in a chat. */
export const REPLY_TIME = 4

export function tick(w: World, dt: number) {
  w.now += dt
  drift(w)
  for (const c of Object.values(w.chats)) if (c.replyAt !== undefined && w.now >= c.replyAt) answerChat(w, c)
}

/** The airport staff's fixed face. */
export const AIRPORT_STAFF_LOOK: Look = { skin: '#f0c8a0', hair: '#2f3b52', shirt: '#24579e', pants: '#2f3542', extra: 'cap', style: 7 }

/** `guests` make it a meeting, which the employee chairs. */
export interface NewChat { teamId: string; replicaId: string; guests?: string[]; mentions?: string[]; text: string; images?: Attachment[]; files?: Attachment[] }

/** A chat exists from the user's first message on; the employee answers a few seconds later. */
export function createChat(w: World, i: NewChat): Chat {
  const r = w.replicas[i.replicaId]
  const chat: Chat = { id: uid(w, 'chat'), teamId: i.teamId, replicaId: i.replicaId, name: r.name, look: r.look, model: r.model, tokens: 0, messages: [], createdAt: w.now }
  w.chats[chat.id] = chat
  invite(w, chat, i.guests ?? [])
  sayInChat(w, chat.id, i.text, i.images, i.files, i.mentions)
  return chat
}

/** How many employees a meeting holds at most: each message can ask every one of them. */
export const MAX_CHAT_PEOPLE = 6

/** Whether an employee chairs a chat or is a guest of it, whether or not they have left since. */
export const chatHas = (chat: Chat, replicaId: string) => replicaId === chat.replicaId || !!chat.guests?.some((g) => g.replicaId === replicaId)

/** Brings into a chat whoever of its company is mentioned and not in it yet, up to the most it holds. With `before`, the chat shows they joined there; those it starts with did not join. */
function invite(w: World, chat: Chat, ids: string[], before?: number) {
  for (const id of ids) {
    const r = w.replicas[id]
    if (!r || !worksIn(r, chat.teamId) || chatHas(chat, id) || 1 + (chat.guests?.length ?? 0) >= MAX_CHAT_PEOPLE) continue
    chat.guests = [...chat.guests ?? [], { replicaId: r.id, name: r.name, look: r.look, model: r.model }]
    if (before !== undefined) chat.joins = [...chat.joins ?? [], { before, replicaId: r.id, name: r.name }]
  }
}

/** Who reply to a message, in turn: those it mentions, in that order, or else the chair alone. "@All" comes as everyone mentioned, the chair last to sum up. Those who left are skipped; the airport staff are ''. */
export function speakersFor(w: World, chat: Chat, mentions: string[] = []): string[] {
  if (!chat.teamId) return ['']
  const wanted = mentions.length ? mentions : [chat.replicaId]
  return [...new Set(wanted)].filter((id) => w.replicas[id] && chatHas(chat, id))
}

/** Who may act outside the chat on a message, change settings or ask the user: the one it mentions alone, or the chair. */
export const actorOf = (chat: Chat, mentions: string[] = []) => (mentions.length === 1 ? mentions[0] : chat.replicaId)

/** The actor of the round under way, from the user's last message. */
export const roundActor = (chat: Chat) => actorOf(chat, chat.history ? chat.history.mentions : chat.messages.findLast((m) => m.from === 'user')?.mentions)

/** Brings an employee of the chat's company into it, as mentioning them would, while nobody is replying. */
export function inviteToChat(w: World, id: string, replicaId: string) {
  const chat = w.chats[id]
  if (!chat || chat.replyAt !== undefined || chat.change) return
  invite(w, chat, [replicaId], chat.messages.length)
}

/** Has a guest chair the meeting, the chair becoming a guest. */
export function setChatChair(w: World, id: string, replicaId: string) {
  const chat = w.chats[id]
  const at = chat?.guests?.findIndex((g) => g.replicaId === replicaId) ?? -1
  if (!chat || at < 0 || !w.replicas[replicaId] || chat.replyAt !== undefined || chat.change) return
  swapChair(chat, at)
}

function swapChair(chat: Chat, at: number) {
  const g = chat.guests![at]
  chat.guests![at] = { replicaId: chat.replicaId, name: chat.name, look: chat.look, model: chat.model }
  Object.assign(chat, { replicaId: g.replicaId, name: g.name, look: g.look, model: g.model })
  delete chat.effort
}

export interface NewAirportChat { model: string; effort: string; text: string; images?: Attachment[]; files?: Attachment[] }

/** The airport's chat: with the airport staff, on the model picked for it. */
export function createAirportChat(w: World, i: NewAirportChat): Chat {
  const chat: Chat = { id: uid(w, 'chat'), teamId: '', replicaId: '', name: '', look: AIRPORT_STAFF_LOOK, model: i.model, effort: i.effort, tokens: 0, messages: [], createdAt: w.now }
  w.chats[chat.id] = chat
  sayInChat(w, chat.id, i.text, i.images, i.files)
  return chat
}

/** What an airport chat's next reply runs on. */
export function setChatMind(w: World, id: string, model: string, effort: string) {
  const chat = w.chats[id]
  if (!chat || chat.teamId || chat.replyAt !== undefined) return
  chat.model = model
  chat.effort = effort
}

/** Names a chat; an empty name goes back to showing its first message. */
export function renameChat(w: World, id: string, title: string) {
  const chat = w.chats[id]
  if (!chat) return
  const name = title.split(/\s+/).filter(Boolean).join(' ').slice(0, 80)
  if (name) chat.title = name
  else delete chat.title
}

/** Pins a chat to the top of its list, or unpins it; pinning one already pinned keeps when it was pinned. */
export function pinChat(w: World, id: string, pinned: boolean) {
  const chat = w.chats[id]
  if (!chat) return
  if (!pinned) delete chat.pinnedAt
  else chat.pinnedAt ??= w.now
}

/** The employee of a company's chat has left. The airport staff never do. */
const chatLeft = (w: World, chat: Chat) => !!chat.teamId && !w.replicas[chat.replicaId]

/** The user says something, to those mentioned, who join if they are not in the chat yet; with nobody mentioned, to everyone in it. */
export function sayInChat(w: World, id: string, text: string, images: Attachment[] = [], files: Attachment[] = [], mentions: string[] = []) {
  const chat = w.chats[id]
  text = text.trim()
  if (!chat || (!text && !images.length && !files.length) || chatLeft(w, chat)) return
  if (chat.replyAt !== undefined) {
    chat.queue = [...chat.queue ?? [], { id: uid(w, 'queued'), at: w.now, text, ...(images.length ? { images } : {}), ...(files.length ? { files } : {}), ...(mentions.length ? { mentions } : {}) }]
    return
  }
  hearInChat(w, chat, text, images, files, mentions)
}

function hearInChat(w: World, chat: Chat, text: string, images: Attachment[] = [], files: Attachment[] = [], mentions: string[] = []) {
  // after the message that mentions them; those the first message mentions start the chat, so did not join
  invite(w, chat, mentions, chat.messages.length ? chat.messages.length + 1 : undefined)
  const [first, ...rest] = speakersFor(w, chat, mentions)
  if (first === undefined) return
  delete chat.question
  delete chat.change
  chat.messages.push({ at: w.now, from: 'user', text, ...(images.length ? { images } : {}), ...(files.length ? { files } : {}), ...(mentions.length ? { mentions } : {}) })
  chat.replyAt = w.now + REPLY_TIME
  chat.speaker = first
  chat.next = rest
  // perhaps another chat: the pond goes by those
  mockGrowLandmarks(w)
}

/** The user's answer on a chat's card. The simulator keeps no blueprints' versions: it only moves the chat on. */
export function resolveChatChange(w: World, id: string, approve: boolean) {
  const chat = w.chats[id]
  if (!chat?.change) return
  delete chat.change
  chat.messages.push({ at: w.now, from: 'tool', text: approve ? say2(w, '同意修改', 'Change approved') : say2(w, '拒絕修改', 'Change refused'), by: chat.speaker })
  chat.replyAt = w.now + REPLY_TIME
}

export function replicaSkills(w: World, replicaId: string): SkillInfo[] {
  const names = blueprintSkills(w, w.replicas[replicaId]?.blueprintId ?? '').flatMap((names) => names ?? [])
  return [...new Set(names)].map((name) => ({ name, description: '' }))
}

/**
 * The prototype reads no files: a pack of a source brings what the source is made up to have, and one that takes
 * every skill of a place written into it a few made up.
 */
export function blueprintSkills(w: World, id: string): (string[] | null)[] {
  return (w.blueprints[id]?.skills ?? []).map((p) => {
    if (p.sourceId) {
      const s = w.sources[p.sourceId]
      return s ? itemsOf(s).filter((it) => covers(p, it)).map((it) => it.name) : null
    }
    return (p.include ?? MOCK_SKILLS).filter((name) => !p.exclude.includes(name))
  })
}

/** The skills the prototype makes up for a folder of skills. */
const MOCK_SKILLS = ['code-review', 'tdd', 'summarize', 'handoff']

const MOCK_FILES: FileInfo[] = [
  { path: 'docs', dir: true }, { path: 'node_modules', dir: true, ignored: true }, { path: 'src', dir: true },
  { path: '.gitignore', dir: false }, { path: 'package.json', dir: false }, { path: 'README.md', dir: false }, { path: 'my notes.txt', dir: false },
  { path: 'docs/design.md', dir: false }, { path: 'src/components', dir: true }, { path: 'src/app.ts', dir: false }, { path: 'src/app.test.ts', dir: false },
  { path: 'src/components/Menu.tsx', dir: false }, { path: 'src/components/Menu.test.tsx', dir: false },
]

/** What the sample project's files hold. */
const MOCK_TEXT: Record<string, string> = {
  '.gitignore': 'node_modules/\ndist/\n.env\n',
  'package.json': '{\n  "name": "acme-shop",\n  "private": true,\n  "scripts": {\n    "dev": "vite",\n    "test": "vitest run"\n  }\n}\n',
  'README.md': '# Acme Shop\n\nThe online store.\n\n## Run\n\n```sh\nnpm install\nnpm run dev\n```\n',
  'my notes.txt': 'Check the banner on mobile.\n',
  'docs/design.md': '# Design\n\nThe menu opens from the top bar and closes on Escape.\n',
  'src/app.ts': "import { Menu } from './components/Menu'\n\nexport function start(root: HTMLElement) {\n  root.append(Menu({ items: ['Home', 'Shop', 'Cart'] }))\n}\n",
  'src/app.test.ts': "import { expect, it } from 'vitest'\nimport { start } from './app'\n\nit('shows the menu', () => {\n  const root = document.createElement('div')\n  start(root)\n  expect(root.textContent).toContain('Shop')\n})\n",
  'src/components/Menu.tsx': "export interface MenuProps {\n  items: string[]\n}\n\nexport function Menu({ items }: MenuProps) {\n  const nav = document.createElement('nav')\n  for (const item of items) {\n    const link = document.createElement('a')\n    link.textContent = item\n    nav.append(link)\n  }\n  return nav\n}\n",
  'src/components/Menu.test.tsx': "import { expect, it } from 'vitest'\nimport { Menu } from './Menu'\n\nit('lists every item', () => {\n  expect(Menu({ items: ['a', 'b'] }).children).toHaveLength(2)\n})\n",
}

/** The prototype's project: what a file holds, or an error for one it does not have. */
export function projectFile(path: string): string {
  if (!MOCK_FILES.some((f) => f.path === path && !f.dir)) throw new Error(`專案資料夾裡沒有 ${path}`)
  return MOCK_TEXT[path] ?? ''
}

/** One level of the prototype's project, as the backend lists it: folders first, then by name, case aside. */
export function projectTree(path: string): { entries: { name: string; path: string; kind: 'dir' | 'file'; ignored?: boolean }[]; truncated: boolean } {
  if (path && !MOCK_FILES.some((f) => f.path === path && f.dir)) throw new Error(`專案資料夾裡沒有 ${path}`)
  const prefix = path ? `${path}/` : ''
  const entries = MOCK_FILES
    .filter((f) => f.path.startsWith(prefix) && !f.path.slice(prefix.length).includes('/'))
    .map((f) => ({ name: f.path.slice(prefix.length), path: f.path, kind: f.dir ? 'dir' as const : 'file' as const, ...(f.ignored && { ignored: true }) }))
    .sort((a, b) => a.kind.localeCompare(b.kind) || a.name.toLowerCase().localeCompare(b.name.toLowerCase()))
  return { entries, truncated: false }
}

/** The blueprint the airport staff work by. */
export const AIRPORT_BLUEPRINT_ID = 'preset-airport'

/** What the airport staff can name with "$", made up as the backend's: the home folder's skills, then every blueprint's. */
export function airportSkills(w: World): SkillInfo[] {
  const names = [...MOCK_SKILLS, ...Object.keys(w.blueprints).sort().flatMap((id) => blueprintSkills(w, id).flatMap((names) => names ?? []))]
  return [...new Set(names)].map((name) => ({ name, description: '' }))
}

/** A skill of someone in the chat, made up as its pack is. */
export function chatSkill(w: World, chatId: string, name: string): SkillText {
  const chat = w.chats[chatId]
  const ids = chat ? [chat.replicaId, ...(chat.guests ?? []).map((g) => g.replicaId)] : []
  const has = chat && !chat.teamId
    ? airportSkills(w).some((s) => s.name === name)
    : ids.some((id) => blueprintSkills(w, w.replicas[id]?.blueprintId ?? '').some((names) => names?.includes(name)))
  if (!has) {
    throw new Error(`找不到技能 ${name}`)
  }
  return { name, description: '', path: `skills/${name}/SKILL.md`, text: `# ${name}\n\n原型不讀檔案，這裡只是示意。` }
}

/** One of a source's skills, by its path among the source's items. */
export function sourceSkill(w: World, sourceId: string, path: string): SkillText {
  const s = w.sources[sourceId]
  const it = s && itemsOf(s).find((x) => x.path === path)
  if (!it) throw new Error(`找不到技能 ${path}`)
  return { name: it.name, description: it.description, path: `${path}/SKILL.md`, text: `# ${it.name}\n\n原型不讀檔案，這裡只是示意。` }
}

export function searchFiles(query: string): FileInfo[] {
  const at = query.lastIndexOf('/')
  const folder = query.slice(0, at + 1)
  const q = query.toLowerCase()
  return MOCK_FILES.filter((f) => (query && at < 0
    ? f.path.toLowerCase().includes(q)
    : f.path.startsWith(folder) && !f.path.slice(folder.length).includes('/') && f.path.toLowerCase().startsWith(q)))
}

/** The failed reply, the chat's last message, is tried again by whoever wrote it. */
export function retryChat(w: World, id: string) {
  const chat = w.chats[id]
  const last = chat?.messages.at(-1)
  if (!chat || !last?.failed || chat.replyAt !== undefined || chatLeft(w, chat)) return
  chat.messages.pop()
  chat.speaker = last.by ?? chat.replicaId
  delete chat.next
  chat.replyAt = w.now + REPLY_TIME
}

/** Stops the reply under way, and the rest of the round. */
export function stopChat(w: World, id: string) {
  if (!w.chats[id]) return
  delete w.chats[id].replyAt
  delete w.chats[id].next
}

/** A queued message goes ahead of the rest; with no reply being written it goes now. The simulator has no tool calls to wait on. */
export function steerChat(w: World, id: string, queued: string) {
  const chat = w.chats[id]
  const q = chat?.queue?.find((x) => x.id === queued)
  if (!chat || !q || chatLeft(w, chat)) return
  const rest = chat.queue!.filter((x) => x !== q)
  const steered = { ...q, steer: true }
  if (chat.replyAt === undefined) {
    chat.queue = [steered, ...rest]
    sendQueued(w, chat)
    return
  }
  const at = rest.filter((x) => x.steer).length
  chat.queue = [...rest.slice(0, at), steered, ...rest.slice(at)]
}

/** Takes a message out of the queue, for the user to change it. */
export function unqueueChat(w: World, id: string, queued: string) {
  const chat = w.chats[id]
  if (chat?.queue) chat.queue = chat.queue.filter((x) => x.id !== queued)
}

function sendQueued(w: World, chat: Chat) {
  const [next, ...rest] = chat.queue ?? []
  if (!next || chat.replyAt !== undefined || chatLeft(w, chat)) return
  chat.queue = rest
  hearInChat(w, chat, next.text, next.images, next.files, next.mentions)
}

/** Takes back one of the user's messages and all that came after it. */
export function rewindChat(w: World, id: string, index: number) {
  const chat = w.chats[id]
  if (chat?.messages[index]?.from !== 'user') return
  chat.messages.length = index
  for (const h of [...chat.handoffs ?? [], ...chat.joins ?? []]) h.before = Math.min(h.before, index)
  delete chat.replyAt
  delete chat.next
  delete chat.question
  delete chat.change
}

/** Whether a chat can be handed off at a message: the user's, or the employee's that ends a reply, since a reply is not split; so not within a reply still being written. */
export function canHandOff(messages: Chat['messages'], index: number, replying = false) {
  const m = messages[index]
  if (m?.from === 'user') return true
  if (replying && !messages.slice(index + 1).some((x) => x.from === 'user')) return false
  return m?.from === 'agent' && messages.slice(index + 1).find((x) => x.from !== 'tool')?.from !== 'agent'
}

/** What a copy handed off from a chat is named: its name, or the first message it shows without one, after a mark in the sample world's language; a name already marked is not marked again, and it is cut to what the user may give. */
function handOffTitle(w: World, chat: Chat) {
  let base = chat.title || (chat.messages[0]?.text ?? '').split(/\s+/).filter(Boolean).join(' ') || chat.id
  const prefix = say2(w, '交接：{name}', 'Handoff: {name}', { name: '' })
  if (base.startsWith(prefix)) base = base.slice(prefix.length)
  const room = 80 - [...prefix].length - 1
  if ([...base].length > room) base = [...base].slice(0, room).join('') + '…'
  return prefix + base
}

/** Copies a chat up to a message into a new chat, with the employee it had or another of the company who takes over. Nobody replies until the user says something in it. */
export function handOffChat(w: World, id: string, index: number, replicaId: string): Chat | undefined {
  const chat = w.chats[id]
  const m = chat?.messages[index]
  if (!m || m.from === 'tool') return undefined
  const taker = w.replicas[replicaId]
  if (chat.teamId ? !worksIn(taker, chat.teamId) : replicaId !== '') return undefined
  if (chat.replyAt !== undefined && !chat.messages.slice(index).some((x) => x.from === 'user')) return undefined
  const next = m.from === 'user' ? -1 : chat.messages.findIndex((x, i) => i > index && x.from === 'user')
  const keep = m.from === 'user' ? index + 1 : next < 0 ? chat.messages.length : next
  const fork: Chat = { ...chat, id: uid(w, 'chat'), messages: chat.messages.slice(0, keep).map((x) => ({ ...x })), handoffs: chat.handoffs?.map((h) => ({ ...h })), title: handOffTitle(w, chat), tokens: 0, createdAt: w.now }
  // it keeps the name marked as handed off, but not the pin
  delete fork.pinnedAt
  // a meeting handed to anyone, its chair too, goes on with them alone
  delete fork.guests
  // they take over from the user's message, or after the reply it ends with; handed to the same employee it is still marked, so the copy shows where it came from
  fork.handoffs = [...fork.handoffs ?? [], { before: m.from === 'user' ? index : keep, replicaId: chat.replicaId, name: chat.name, chatId: chat.id }]
  if (taker && replicaId !== chat.replicaId) {
    Object.assign(fork, { replicaId, name: taker.name, look: taker.look, model: taker.model })
    delete fork.effort
  }
  // who joined after where it is copied from did so in the original alone
  fork.joins = chat.joins?.filter((j) => j.before <= keep).map((j) => ({ ...j }))
  if (!fork.joins?.length) delete fork.joins
  if (keep < chat.messages.length) delete fork.question
  delete fork.change // a copy cannot agree for the original
  delete fork.unread
  delete fork.replyAt
  delete fork.next
  delete fork.queue
  w.chats[fork.id] = fork
  return fork
}

export function readChat(w: World, id: string) {
  if (w.chats[id]) delete w.chats[id].unread
}

/** Sets the question waiting on the user aside, unanswered, without waking the employee. */
export function skipChatQuestion(w: World, id: string) {
  const chat = w.chats[id]
  if (chat && chat.replyAt === undefined) delete chat.question
}

export function deleteChat(w: World, id: string) {
  delete w.chats[id]
}

function answerChat(w: World, chat: Chat) {
  delete chat.replyAt
  chat.unread = true
  chat.tokens += 1200
  const by = chat.speaker ? { by: chat.speaker } : {}
  const asked = chat.messages.findLast((m) => m.from === 'user')?.text ?? ''
  // a question gets one back from whoever may ask this round, to show what an employee asking looks like
  if (/[?？]$/.test(asked) && (chat.speaker ?? '') === roundActor(chat)) {
    chat.messages.push({ at: w.now, from: 'agent', text: say2(w, '你想先做哪一個？', 'Which do you want first?'), ...by })
    chat.question = { options: [say2(w, '先做前端', 'The frontend first'), say2(w, '先做後端', 'The backend first')] }
  } else chat.messages.push({ at: w.now, from: 'agent', text: say2(w, '收到。這是模擬的回覆，要實際對話請接上後端。', 'Got it. This is a simulated reply; connect the backend for a real chat.'), ...by })
  // the next one in the round replies, unless the chat now waits on the user
  const next = (chat.next ?? []).filter((id) => w.replicas[id])
  if (next.length && !chat.question) {
    chat.speaker = next[0]
    chat.next = next.slice(1)
    chat.replyAt = w.now + REPLY_TIME
    return
  }
  delete chat.next
  sendQueued(w, chat)
}

// ---------- team, replicas, blueprints ----------

export const SKINS = ['#f2c9a0', '#e0ac7e', '#c68a5a', '#8d5a3b', '#f6d7b8', '#a86d48', '#6b4330', '#ecc5a5']
/** Natural shades first, then a few dyed ones. */
export const HAIRS = ['#2b1d14', '#5a3a22', '#c99a4a', '#1c1c1c', '#8a3b2a', '#d9d4c7', '#e8c872', '#3f5fa8', '#d97aa8', '#5a9a8a']

/** A steady number for an id (FNV-1a), the same the figure uses when a look has no `style`. */
const seedOfId = (id: string) => [...id].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619), 2166136261) >>> 0

/** How a provider is signed in to, as given: the whole API key, or a subscription's sign-in. */
export type ProviderLogin = { kind: 'apiKey'; apiKey: string } | { kind: 'subscription' }

/** Only the key's last four characters are kept, to tell keys apart. A subscription is saved once signed in. */
const authOf = (l: ProviderLogin): ProviderAuth =>
  l.kind === 'apiKey' ? { kind: 'apiKey', keyHint: l.apiKey.trim().slice(-4) } : { kind: 'subscription', signedIn: true }

/** Add a model provider, with the models it lists; names are trimmed and each model kept once. */
export function addProvider(w: World, input: Pick<ModelProvider, 'name' | 'kind' | 'baseUrl' | 'models' | 'thinking' | 'contextWindow'> & { login: ProviderLogin }): ModelProvider {
  const id = uid(w, 'mp')
  const auth = authOf(input.login)
  w.providers[id] = {
    id, name: input.name.trim(), kind: input.kind, auth,
    baseUrl: auth.kind === 'subscription' ? '' : input.baseUrl.trim(),
    models: [...new Set(input.models.map((m) => m.trim()).filter(Boolean))],
    thinking: input.thinking,
    ...(fixedContext(input.kind) || !input.contextWindow ? {} : { contextWindow: input.contextWindow }),
  }
  return w.providers[id]
}

/** Whether a provider's kind decides how many tokens its models read, leaving none to set. */
export const fixedContext = (kind: ModelProvider['kind']) => kind === 'anthropic' || kind === 'openai'

/**
 * Change a provider's name, address or sign-in; its kind, and so its models, stay. A null login keeps
 * the one it has, as does an empty key for a provider already on a key.
 */
export function updateProvider(w: World, id: string, input: { name: string; baseUrl: string; login: ProviderLogin | null; contextWindow?: number }) {
  const p = w.providers[id]
  if (!p) return
  const keep = !input.login || (input.login.kind === 'apiKey' && !input.login.apiKey.trim() && p.auth.kind === 'apiKey')
  if (!keep) p.auth = authOf(input.login!)
  p.name = input.name.trim()
  p.baseUrl = p.auth.kind === 'subscription' ? '' : input.baseUrl.trim()
  if (input.contextWindow !== undefined && !fixedContext(p.kind)) p.contextWindow = input.contextWindow || undefined
}

/** Turn some of a provider's models off, so no list offers them, or back on; all or none change. Whoever runs on one keeps it. */
export function setModelsHidden(w: World, id: string, models: string[], hidden: boolean) {
  const p = w.providers[id]
  if (!p || !models.every((m) => p.models.includes(m))) return
  const rest = (p.hidden ?? []).filter((m) => !models.includes(m))
  const next = hidden ? [...new Set([...rest, ...models])].sort() : rest
  if (next.length) p.hidden = next
  else delete p.hidden
}

/** Employees, in any company, running on a model the provider offers. */
export const providerUsers = (w: World, id: string) => {
  const models = w.providers[id]?.models ?? []
  return Object.values(w.replicas).filter((r) => models.includes(r.model))
}

/** Remove a provider no one runs on; false (and nothing removed) while anyone still does. */
export function deleteProvider(w: World, id: string): boolean {
  if (!w.providers[id] || providerUsers(w, id).length) return false
  delete w.providers[id]
  return true
}

/** What a new employee runs on unless another model is picked; blueprints leave the model to the employee. */
export const DEFAULT_MODEL = 'claude-sonnet-5'

/** An employee's own settings, as their sheet fills them in: what they work by in place of a blueprint. */
export type OwnSettings = Pick<Blueprint, 'source' | 'prompt' | 'comment' | 'skills' | 'tools' | 'from'>

/** Give r settings of their own, or rewrite theirs; they go by r's name and look and never update themselves. */
function ownBlueprint(w: World, r: Replica, own: OwnSettings) {
  const old = w.blueprints[r.blueprintId]
  const id = old?.owner === r.id ? old.id : uid(w, 'bp')
  w.blueprints[id] = { ...own, id, name: r.name, look: r.look, owner: r.id }
  r.blueprintId = id
  adoptSources(w)
}

/** r's own settings go with them. */
function dropOwnBlueprint(w: World, r: Replica) {
  if (w.blueprints[r.blueprintId]?.owner === r.id) delete w.blueprints[r.blueprintId]
}

/** Change an employee; `own` gives them settings of their own, and a new `blueprintId` instead lets theirs go. */
export function updateReplica(w: World, id: string, p: Pick<Replica, 'name' | 'blueprintId' | 'model' | 'effort' | 'look'>, own?: OwnSettings) {
  const r = w.replicas[id]
  if (!r) return
  if (!own && p.blueprintId !== r.blueprintId) dropOwnBlueprint(w, r)
  Object.assign(r, own ? { ...p, blueprintId: r.blueprintId } : p)
  const mine = w.blueprints[r.blueprintId]
  if (own) ownBlueprint(w, r, own)
  else if (mine?.owner === r.id) Object.assign(mine, { name: r.name, look: r.look })
}

export function hire(
  w: World, teamId: string, blueprintId: string, name: string, look?: Replica['look'],
  mind: Partial<Pick<Replica, 'model' | 'effort'>> = {}, own?: OwnSettings, copyOf?: string,
): Replica {
  const id = uid(w, 'rep')
  const r: Replica = {
    id,
    teamId,
    blueprintId,
    name,
    // their own cut and clothes, from their id: the blueprint's style draws the blueprint's icon, not them
    look: look ?? { ...(w.blueprints[blueprintId]?.look ?? AIRPORT_STAFF_LOOK), skin: pick(w, SKINS), hair: pick(w, HAIRS), style: seedOfId(id) },
    model: mind.model ?? DEFAULT_MODEL,
    effort: mind.effort ?? 'default',
    // a copy starts with the memory of whoever it copies
    memory: copyOf ? clone(w.replicas[copyOf]?.memory ?? []) : [],
    hiredAt: w.now,
  }
  w.replicas[r.id] = r
  if (own) ownBlueprint(w, r, own)
  return r
}

/**
 * Whether a company other than `stays` would have nobody able to work there once employee `id` is gone, as the backend's
 * strands: a company keeps one of its own or of the staffing agency's.
 */
export const strands = (w: World, id: string, stays = '') => {
  const r = w.replicas[id]
  return !!r && Object.keys(w.teams).some((t) => t !== stays && worksIn(r, t) && !Object.values(w.replicas).some((x) => x.id !== id && worksIn(x, t)))
}

/** Refuses letting employee `id` go by throwing, as the backend's checkLeave; changes nothing. */
function checkLeave(w: World, id: string, stays = ''): Replica {
  const r = w.replicas[id]
  if (!r) throw new Error(`找不到員工`)
  if (strands(w, id, stays)) throw new Error(`公司至少要有一位員工`)
  return r
}

/** Lets an employee go, as the backend's Fire: a company keeps one employee able to work there, its own or the staffing agency's. Refusals throw. */
export function fire(w: World, id: string) {
  const r = checkLeave(w, id)
  endChatsOf(w, id)
  dropOwnBlueprint(w, r)
  delete w.replicas[id]
}

/**
 * Moves an employee between a company and the staffing agency, as the backend's MoveReplica. Into the agency they stay
 * who they are, with their chats, as they can still work for the company. Out of it they are let go, as `fire` does,
 * and hired anew at `to` with the same name, look, settings, model, level and own memory; their chats stay behind, as
 * does the company's memory. All or nothing: a refusal throws before anything changes.
 */
export function moveReplica(w: World, id: string, to: string): Replica {
  const r = w.replicas[id]
  if (!r) throw new Error(`找不到員工`)
  if (to !== STAFFING_ID && !w.teams[to]) throw new Error(`找不到公司`)
  if ((r.teamId === STAFFING_ID) === (to === STAFFING_ID)) throw new Error(`只能在公司和移民署之間移動員工`)
  if (to === STAFFING_ID) {
    r.teamId = to
    return r
  }
  checkLeave(w, id, to)
  const moved = rehire(w, r, to)
  // there first, so the company they move into is not found with nobody
  w.replicas[moved.id] = moved
  fire(w, id)
  return moved
}

/**
 * Someone new at `to` in r's place, with r's name, look, model, level and own memory; settings of r's own are copied
 * to them. r is still there, for the caller to let go before adding who comes back.
 */
function rehire(w: World, r: Replica, to: string): Replica {
  const own = w.blueprints[r.blueprintId]?.owner === r.id ? clone(w.blueprints[r.blueprintId]) : undefined
  const moved: Replica = { ...clone(r), id: uid(w, 'rep'), teamId: to, hiredAt: w.now }
  if (own) {
    own.id = uid(w, 'bp')
    own.owner = moved.id
    w.blueprints[own.id] = own
    moved.blueprintId = own.id
  }
  return moved
}

/** An employee leaves their chats: a reply of theirs stops, and a meeting they chaired goes on with the first guest still there. */
function endChatsOf(w: World, id: string) {
  for (const chat of Object.values(w.chats)) {
    if (chat.next) chat.next = chat.next.filter((x) => x !== id)
    if (chat.speaker === id || (chat.replicaId === id && !chat.speaker)) delete chat.change
    if ((chat.speaker === id || chat.replicaId === id) && chat.replyAt !== undefined) {
      delete chat.replyAt
      delete chat.next
    }
    const heir = chat.replicaId === id ? chat.guests?.findIndex((g) => g.replicaId !== id && w.replicas[g.replicaId]) ?? -1 : -1
    if (heir >= 0) swapChair(chat, heir)
  }
}

/** Employees made from a blueprint, in every company. */
export const blueprintUsers = (w: World, id: string) => Object.values(w.replicas).filter((r) => r.blueprintId === id)

/**
 * Remove a blueprint anyone can be hired from. Employees made from it move to blueprint `to` first; without a `to` that
 * can take them (another one anyone is hired from, not the airport staff's), it is false and nothing changes.
 */
export function deleteBlueprint(w: World, id: string, to?: string): boolean {
  if (!w.blueprints[id] || w.blueprints[id].owner) return false
  const users = blueprintUsers(w, id)
  if (users.length) {
    const target = to ? w.blueprints[to] : undefined
    if (!target || target.owner || to === id || to === AIRPORT_BLUEPRINT_ID) return false
    for (const r of users) r.blueprintId = to!
  }
  delete w.blueprints[id]
  return true
}

/** Every Git source a blueprint reads: its own, then those of its skill packs. */
export function gitSources(bp: Blueprint): GitSource[] {
  return [bp.source, ...bp.skills.map((p) => p.source)].filter((s): s is GitSource => s?.kind === 'git')
}

/** Why an update can fail, besides a missing upstream. */
const UPDATE_ERRORS = { zh: ['驗證失敗，沒有讀取權限', '新版本缺少 SKILL.md', '下載逾時'], en: ['Authentication failed: no read access', 'The new version has no SKILL.md', 'The download timed out'] }

/**
 * Move a Git source to its newest version. It fails when the upstream can't be found, and now and then for
 * other reasons; a failed update keeps the version in use. Either way the attempt is recorded.
 */
export function updateSource(w: World, s: GitSource) {
  const error = !s.upstream ? say2(w, '找不到上游', 'Upstream not found') : chance(w, 0.25) ? pick(w, mockText(w.language, UPDATE_ERRORS.zh, UPDATE_ERRORS.en)) : undefined
  s.update = error ? { at: w.now, ok: false, error } : { at: w.now, ok: true }
  if (error) return
  s.commit = s.latest
  s.ref = s.latestRef
}

/** Update every source of a blueprint that is behind or can't be reached. */
export function updateBlueprint(w: World, id: string) {
  const bp = w.blueprints[id]
  if (!bp) return
  for (const s of gitSources(bp)) if (!s.upstream || s.commit !== s.latest) updateSource(w, s)
}

const bump = (ref: string) => {
  const m = ref.match(/^v(\d+)\.(\d+)\.(\d+)$/)
  return m ? `v${m[1]}.${Number(m[2]) + 1}.0` : ref
}

/**
 * Now and then one of the Git repos a blueprint reads (its own or a skill pack's) gets a new upstream
 * version, left for the user to apply. Repos whose upstream is gone get none.
 */
function drift(w: World) {
  if (w.now < w.nextDriftAt) return
  w.nextDriftAt = w.now + between(w, 90, 160)
  const kept = Object.values(w.sources ?? {}).filter((s) => s.kind === 'git' && s.upstream)
  if (kept.length && chance(w, 0.5)) {
    // a source kept apart: those that apply updates themselves move at once
    const s = pick(w, kept)
    s.latest = hex(w)
    if (s.autoApply) s.commit = s.latest
    return
  }
  const all = Object.values(w.blueprints).flatMap((bp) => gitSources(bp).filter((s) => s.upstream).map((s) => ({ bp, s })))
  if (!all.length) return
  const { bp, s } = pick(w, all)
  s.latest = hex(w)
  s.latestRef = bump(s.latestRef)
  w.events.push({ kind: 'blueprintUpdated', blueprintId: bp.id, commit: s.latest })
}

export function createTeam(
  w: World, input: { name: string; folder: string; targetBranch: string; branches: string[]; initializedGit: boolean },
): Team {
  const id = uid(w, 'team')
  const team: Team = { id, ...input, prompt: '', memory: [], createdAt: w.now, settings: { timeoutMin: 120 } }
  w.teams[id] = team
  // the pier goes by the companies
  mockGrowLandmarks(w)
  return team
}

/** A request the simulator turns down, as the backend would: `code` is the API's error code. */
export class Refusal extends Error {
  constructor(message: string, readonly code: string) {
    super(message)
  }
}

/**
 * Close a company, as the backend's DeleteTeam: its own employees in `keep` move to the staffing agency first, as
 * someone new with their own memory and own settings but not their chats; everyone else of its own goes with it, as do
 * all its chats and company memory. Shared blueprints stay. All or nothing: a refusal throws before anything changes.
 * The prototype has no real folders, so `removeFiles` deletes nothing here.
 */
export function deleteTeam(w: World, teamId: string, keep: string[] = [], _opts: { removeFiles: boolean } = { removeFiles: false }) {
  if (!w.teams[teamId]) throw new Refusal(say2(w, '找不到公司', 'Company not found'), 'not_found')
  const moving: Replica[] = []
  for (const id of keep) {
    const r = w.replicas[id]
    if (!r) throw new Refusal(say2(w, '找不到要移到移民署的員工', 'No such employee to move to the immigration office'), 'invalid_request')
    if (r.teamId !== teamId) {
      throw new Refusal(say2(w, '{name} 不是這間公司的員工，不能隨公司移到移民署', '{name} is not one of this company\'s employees and cannot move to the immigration office with it', { name: r.name }), 'invalid_request')
    }
    if (moving.includes(r)) throw new Refusal(say2(w, '{name} 選了兩次', '{name} is picked twice', { name: r.name }), 'invalid_request')
    moving.push(r)
  }
  for (const r of moving) {
    const moved = rehire(w, r, STAFFING_ID)
    endChatsOf(w, r.id)
    dropOwnBlueprint(w, r)
    delete w.replicas[r.id]
    w.replicas[moved.id] = moved
  }
  for (const r of Object.values(w.replicas)) {
    if (r.teamId !== teamId) continue
    dropOwnBlueprint(w, r)
    delete w.replicas[r.id]
  }
  for (const c of Object.values(w.chats)) if (c.teamId === teamId) delete w.chats[c.id]
  delete w.teams[teamId]
}

export function setLanguage(w: World, language: Locale) {
  w.language = language
  installPresets(w)
}

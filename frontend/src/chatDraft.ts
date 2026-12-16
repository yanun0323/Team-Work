// Drafts and pending operations belong to the chat, not the sheet: the sheet may close or reopen before a request
// finishes. Only in memory, until the app closes.
import { create } from 'zustand'
import type { Attachment, Chat } from './core/domain/types'
import { islandScope } from './core/island'

export interface ChatDraft {
  text: string
  images: Attachment[]
}

interface Composer {
  draft: ChatDraft
  saved: ChatDraft[]
  busy?: 'send' | 'take'
  upload?: Promise<void>
}
const EMPTY: ChatDraft = { text: '', images: [] }
const idle: Composer = { draft: EMPTY, saved: [] }
const written = (d: ChatDraft) => !!d.text || !!d.images.length
const useBoxes = create<Map<string, Composer>>(() => new Map())
const get = (key: string) => useBoxes.getState().get(key) ?? idle
function put(key: string, box: Composer) {
  const next = new Map(useBoxes.getState())
  if (box.busy || box.upload || written(box.draft) || box.saved.length) next.set(key, box)
  else next.delete(key)
  useBoxes.setState(next, true)
}

/** The draft for a chat, or for a new one in a company ('' for the airport), on the island shown. */
export const draftKey = (chatId: string | undefined, teamId: string) => islandScope(chatId ?? `new:${teamId}`)
export const readDraft = (key: string) => get(key).draft
export const saveDraft = (key: string, draft: ChatDraft) => put(key, { ...get(key), draft })

// Never merge a rejected message with what was typed next: they can have different recipients or six files each.
function keep(box: Composer, draft: ChatDraft): Composer {
  if (!written(draft)) return box
  return written(box.draft) || box.busy || box.upload ? { ...box, saved: [draft, ...box.saved] } : { ...box, draft }
}

export function useChatDraft(key: string) {
  const box = useBoxes((boxes) => boxes.get(key) ?? idle)
  const { draft, saved } = box
  const busy = box.busy ?? (box.upload ? 'attach' : undefined)
  const begin = (action: 'send' | 'take') => {
    if (busy || get(key) !== box) return false
    put(key, { ...box, busy: action, draft: action === 'send' ? EMPTY : draft })
    return true
  }
  return {
    ...draft, busy, saved, uploading: !!box.upload,
    setText: (text: string) => saveDraft(key, { ...readDraft(key), text }),
    setImages: (update: (images: Attachment[]) => Attachment[]) => {
      const now = readDraft(key)
      saveDraft(key, { ...now, images: update(now.images) })
    },
    restore: (index: number) => {
      if (busy || get(key) !== box) return
      const rest = saved.filter((_, i) => i !== index)
      put(key, { draft: saved[index], saved: written(draft) ? [draft, ...rest] : rest })
    },
    send: async (submit: () => Promise<Chat | boolean | undefined>) => {
      if (!begin('send')) return
      const scope = islandScope('')
      // The ops return true for a sent message, the created chat for a first message, or undefined on failure.
      const result = await submit()
      if (!result || result === true) {
        const next = { ...get(key), busy: undefined }
        put(key, result ? next : keep(next, draft))
        return
      }
      // A file pasted for the next message may still be uploading under the temporary key.
      const upload = get(key).upload
      if (upload) await upload
      const next = get(key)
      const to = scope + result.id
      const target = get(to)
      put(to, keep({ ...target, saved: [...target.saved, ...next.saved] }, next.draft))
      put(key, idle)
      return result
    },
    take: async (next: ChatDraft, request: () => Promise<boolean | undefined>) => {
      if (!begin('take')) return false
      const ok = await request()
      put(key, { ...get(key), busy: undefined, draft: ok ? next : draft })
      return !!ok
    },
    attach: (read: () => Promise<void>) => {
      if (box.upload || busy === 'take' || get(key) !== box) return
      const upload = read().finally(() => put(key, { ...get(key), upload: undefined }))
      put(key, { ...box, upload })
    },
  }
}

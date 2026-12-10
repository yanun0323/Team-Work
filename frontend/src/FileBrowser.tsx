// The company file's 檔案瀏覽 tab: the project folder as a tree, each folder read as it is opened. Like the other tabs it
// is a list: a file opens on a sheet of its own (FileSheets), where it can be edited, renamed or put in the Trash. A
// folder's own tools are on its row: something new in it, a new name, the Trash and the Finder. A name is typed in
// place, in the tree; one ending in / makes a folder.

import { useRemote } from './core/island'
import { useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { tr } from './core/i18n'
import { CHANGES_FILES, createProjectEntry, openFolder, renameProjectEntry, trashProjectEntry, type TreeEntry } from './core/ops'
import { DeleteTool, type Item } from './DrawerDetail'
import { dirAt, draftKey, followEntry, isDirty, loadDir, toggleFolder, useFileDrafts, viewOf, within } from './fileDrafts'
import { FileIcon, fileKind, FolderIcon, FolderOpenIcon } from './FileIcons'
import { parentOf } from './FileSheets'
import { composing } from './ime'

/** Which sheet is open (by itemKey), and how to open one. */
interface Opens {
  teamId: string
  open: string | null
  onOpen: (x: Item) => void
  /** Puts this sheet out in place of the open ones, or puts them away: a file renamed or gone with its folder. */
  onReplace?: (x: Item | null) => void
}

const fileKey = (path: string) => `file:${path}`

/** Takes the focus to a row once it is listed. */
const focusRow = (path: string) => requestAnimationFrame(() => {
  document.querySelector<HTMLElement>(`.fx-files-row[data-path="${CSS.escape(path)}"]`)?.focus()
})

/** What is being named in the tree: something new in a folder, or a folder's new name. */
type Naming = { kind: 'new'; parent: string } | { kind: 'rename'; path: string } | null

/** What one of the tree's changes did not do, under the row it was asked on. */
type Problem = { path: string; message: string } | null

interface Edits {
  naming: Naming
  problem: Problem
  onAdd: (parent: string) => void
  onRename: (path: string) => void
  onStop: () => void
  /** Each answers what went wrong, or '' once done. */
  create: (parent: string, typed: string) => Promise<string>
  rename: (path: string, typed: string) => Promise<string>
  trash: (path: string) => Promise<void>
}

export function Files(p: Opens) {
  const { teamId, open, onOpen, onReplace } = p
  const expanded = useFileDrafts((s) => viewOf(s.views, teamId).expanded)
  const [naming, setNaming] = useState<Naming>(null)
  const [problem, setProblem] = useState<Problem>(null)
  // the project and every folder left open, on coming to the tab and again on coming back to the app, as files may
  // have changed elsewhere; a folder opened later is read as it opens
  useEffect(() => {
    const load = () => {
      for (const path of ['', ...viewOf(useFileDrafts.getState().views, teamId).expanded]) void loadDir(teamId, path)
    }
    load()
    window.addEventListener('focus', load)
    return () => window.removeEventListener('focus', load)
  }, [teamId])
  const toggle = (path: string) => {
    const opening = !expanded.includes(path)
    toggleFolder(teamId, path)
    if (opening) void loadDir(teamId, path)
  }
  // the file open on the sheets, when it is at `at` or inside it
  const openUnder = (at: string) => {
    const path = open?.startsWith('file:') ? open.slice('file:'.length) : null
    return path !== null && within(path, at) ? path : null
  }
  const edits: Edits = {
    naming,
    problem,
    onAdd: (parent) => {
      setProblem(null)
      if (parent && !expanded.includes(parent)) toggle(parent)
      setNaming({ kind: 'new', parent })
    },
    onRename: (path) => {
      setProblem(null)
      setNaming({ kind: 'rename', path })
    },
    onStop: () => setNaming(null),
    create: async (parent, typed) => {
      const dir = typed.endsWith('/')
      const name = dir ? typed.slice(0, -1) : typed
      if (!name.trim() || name.includes('/')) return tr('名稱不能有 /')
      try {
        const x = await createProjectEntry(teamId, parent, name, dir ? 'dir' : 'file')
        setNaming(null)
        await loadDir(teamId, parent)
        if (x.kind === 'file') onOpen({ kind: 'file', path: x.path })
        else focusRow(x.path)
        return ''
      } catch (e) {
        return (e as Error).message
      }
    },
    rename: async (path, typed) => {
      if (typed.includes('/')) return tr('名稱不能有 /')
      try {
        const x = await renameProjectEntry(teamId, path, typed)
        const was = openUnder(path)
        const open = viewOf(useFileDrafts.getState().views, teamId).expanded
        followEntry(teamId, path, x.path)
        setNaming(null)
        if (was !== null) onReplace?.({ kind: 'file', path: x.path + was.slice(path.length) })
        await loadDir(teamId, parentOf(path))
        for (const at of open.filter((at) => within(at, path))) void loadDir(teamId, x.path + at.slice(path.length))
        focusRow(x.path)
        return ''
      } catch (e) {
        return (e as Error).message
      }
    },
    trash: async (path) => {
      setProblem(null)
      try {
        await trashProjectEntry(teamId, path)
      } catch (e) {
        setProblem({ path, message: (e as Error).message })
        return
      }
      if (openUnder(path) !== null) onReplace?.(null)
      followEntry(teamId, path)
      await loadDir(teamId, parentOf(path))
    },
  }
  return (
    <div className="fx-d-groups">
      {CHANGES_FILES && (
        <button type="button" className="fx-task fx-task-new fx-flow-new fx-hit" onClick={() => edits.onAdd('')}>{tr('＋ 新增')}</button>
      )}
      <Level {...p} path="" expanded={expanded} onToggle={toggle} edits={edits} />
    </div>
  )
}

/** The entries of one folder, folders first, with the folders that are open shown under them. */
export function Level(p: Opens & { path: string; expanded: string[]; onToggle: (path: string) => void; edits?: Edits }) {
  const { teamId, path, edits } = p
  const dir = useFileDrafts((s) => dirAt(s.dirs, teamId, path))
  const remote = useRemote()
  const drafts = useFileDrafts((s) => s.drafts)
  const adding = edits?.naming?.kind === 'new' && edits.naming.parent === path
  let body: ReactNode
  if (!dir || (dir.status === 'loading' && !dir.entries)) body = <li className="fx-files-note">{tr('讀取中…')}</li>
  else if (dir.status === 'error') body = <li className="fx-files-note" role="alert">{dir.message}</li>
  else if (!dir.entries!.length) body = adding ? null : <li className="fx-files-note">{tr('空資料夾')}</li>
  else body = dir.entries!.map((x) => {
    if (x.kind === 'file') {
      const unsaved = isDirty(drafts[draftKey(teamId, x.path)])
      return (
        <li key={x.path}>
          <button type="button" className={`fx-files-row fx-hit${x.ignored ? ' fx-files-ignored' : ''}`} data-path={x.path} aria-expanded={p.open === fileKey(x.path)}
            aria-controls="fx-detail" onClick={() => p.onOpen({ kind: 'file', path: x.path })}>
            <FileIcon kind={fileKind(x.name)} />
            <span className="fx-files-name">{x.name}</span>
            {unsaved && <span className="fx-files-dot" title={tr('未儲存')}><span className="fx-sr">{tr('未儲存')}</span></span>}
          </button>
        </li>
      )
    }
    const isOpen = p.expanded.includes(x.path)
    const renaming = edits?.naming?.kind === 'rename' && edits.naming.path === x.path
    return (
      <li key={x.path}>
        {renaming
          ? <NameBox initial={x.name} icon={isOpen ? <FolderOpenIcon /> : <FolderIcon />} label={tr('{name} 的新名稱', { name: x.name })}
              onSubmit={(name) => edits.rename(x.path, name)} onCancel={(byKey) => {
                edits.onStop()
                if (byKey) focusRow(x.path)
              }} />
          : <FolderLine entry={x} isOpen={isOpen} remote={remote} {...p} />}
        {edits?.problem?.path === x.path && <p className="fx-files-note" role="alert">{edits.problem.message}</p>}
        {isOpen && <Level {...p} path={x.path} />}
      </li>
    )
  })
  return (
    <ul className="fx-files-level">
      {adding && (
        <li>
          <NameBox initial="" icon={(name) => (name.endsWith('/') ? <FolderIcon /> : <FileIcon kind="text" />)} label={tr('新檔案的名稱')} placeholder={tr('名稱，資料夾在結尾加 /')}
            onSubmit={(name) => edits.create(path, name)} onCancel={(byKey) => {
              edits.onStop()
              if (byKey && path) focusRow(path)
            }} />
        </li>
      )}
      {body}
      {dir?.status !== 'error' && dir?.truncated && <li className="fx-files-note">{tr('只列出前 {count} 項', { count: 5000 })}</li>}
    </ul>
  )
}

/** A folder's row: opens and shuts it, with its tools at the right end while the row is pointed at or focused. */
function FolderLine({ entry: x, isOpen, remote, teamId, onToggle, edits }: {
  entry: TreeEntry; isOpen: boolean; remote: boolean; teamId: string; onToggle: (path: string) => void; edits?: Edits
}) {
  const tools = (edits ? 3 : 0) + (remote ? 0 : 1)
  return (
    <div className="fx-files-line" style={{ '--tools': tools } as CSSProperties}>
      <button type="button" className={`fx-files-row fx-files-folder${x.ignored ? ' fx-files-ignored' : ''}`} data-path={x.path} aria-expanded={isOpen} onClick={() => onToggle(x.path)}>
        {isOpen ? <FolderOpenIcon /> : <FolderIcon />}
        <span className="fx-files-name">{x.name}</span>
      </button>
      {tools > 0 && (
        <span className="fx-files-tools">
          {edits && (
            <>
              <button type="button" className="fx-files-tool" aria-label={tr('在 {name} 裡新增', { name: x.name })} title={tr('新增')} onClick={() => edits.onAdd(x.path)}>
                <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
                  <path d="M8 3v10M3 8h10" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                </svg>
              </button>
              <button type="button" className="fx-files-tool" aria-label={tr('改名')} title={tr('改名')} onClick={() => edits.onRename(x.path)}>
                <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
                  <path d="M2.5 13.5l.6-3L10.6 3l2.4 2.4-7.5 7.5z" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
                </svg>
              </button>
              <DeleteTool what={tr('資料夾')} className="fx-files-tool" onConfirm={() => edits.trash(x.path)} />
            </>
          )}
          {/* on another island Finder would open on that computer's screen */}
          {!remote && <button type="button" className="fx-files-tool fx-files-finder" aria-label={tr('在 Finder 打開')} title={tr('在 Finder 打開')} onClick={() => openFolder(teamId, x.path)}>
            <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
              <path d="M1.75 12.5v-9h4.2l1.5 1.75h6.8v7.25z" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
            </svg>
          </button>}
        </span>
      )}
    </div>
  )
}

/**
 * A name typed in place of a row. Enter or leaving it takes the name; Esc, or a name left empty or as it was, lets it
 * be. What went wrong shows under it, and it stays to be put right; leaving it then lets it be.
 */
export function NameBox({ initial, icon, label, placeholder, onSubmit, onCancel }: {
  initial: string
  /** Before the box; given the name typed, for one that changes with it (a new folder). */
  icon: ReactNode | ((name: string) => ReactNode)
  label: string
  placeholder?: string
  /** Answers what went wrong, or '' once done. */
  onSubmit: (name: string) => Promise<string>
  /** `byKey`: Esc, where the focus goes back to the row; otherwise the focus has gone elsewhere already. */
  onCancel: (byKey: boolean) => void
}) {
  const [name, setName] = useState(initial)
  const [error, setError] = useState('')
  const busy = useRef(false)
  const box = useRef<HTMLInputElement>(null)
  const errorId = useId()
  useEffect(() => {
    const el = box.current
    if (!el) return
    el.focus()
    // the name without its extension, as the Finder picks it
    const dot = initial.lastIndexOf('.')
    el.setSelectionRange(0, dot > 0 ? dot : initial.length)
  }, [initial])
  const submit = async (byKey: boolean) => {
    if (busy.current) return
    const next = name.trim()
    if (!next || next === initial) return onCancel(byKey)
    busy.current = true
    const problem = await onSubmit(next)
    busy.current = false
    setError(problem)
  }
  return (
    <>
      <div className="fx-files-row fx-files-naming">
        {typeof icon === 'function' ? icon(name) : icon}
        <input ref={box} className="fx-files-input" value={name} aria-label={label} placeholder={placeholder} data-esc="box"
          aria-invalid={!!error || undefined} aria-describedby={error ? errorId : undefined} spellCheck={false} autoComplete="off"
          onChange={(e) => {
            setName(e.target.value)
            setError('')
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !composing(e.nativeEvent)) {
              e.preventDefault()
              void submit(true)
            } else if (e.key === 'Escape') {
              e.preventDefault()
              busy.current = true
              onCancel(true)
            }
          }}
          onBlur={() => (error ? onCancel(false) : void submit(false))} />
      </div>
      {error && <p id={errorId} className="fx-files-note" role="alert">{error}</p>}
    </>
  )
}

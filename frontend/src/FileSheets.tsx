// The file browser's sheets, taped over the map like every other detail: a file in the company's project as it is on
// disk, and its edit sheet. Text is edited in a plain text box and saved
// against the fingerprint it was read with, so a change made elsewhere meanwhile is never written over. What is being
// edited lives in fileDrafts, so it outlasts the edit sheet being put away.

import { ImagePreview } from './ImagePreview'
import { useRemote } from './core/island'
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { composing } from './ime'
import { tr } from './core/i18n'
import { ApiError } from './core/backend'
import { CHANGES_FILES, openFolder, openProjectFile, projectImageUrl, renameProjectEntry, saveProjectFile, trashProjectEntry } from './core/ops'
import { useAutoGrow } from './Controls'
import { DeleteTool, EditTool, Heading, type Head } from './DrawerDetail'
import { CodeEditor, CodeFile } from './Highlight'
import { Markdown } from './Markdown'
import {
  draftAt, draftKey, draftOf, dropDraft, editDraftText, followEntry, forgetClean, isDirty, loadDir, markSaved, setDraft, textToSave, useFileDrafts,
} from './fileDrafts'

export const isImage = (path: string) => /\.(png|jpe?g|gif|webp)$/i.test(path)

/** The folder a path is in; '' for the project itself. */
export const parentOf = (path: string) => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '')

const nameOf = (path: string) => path.slice(path.lastIndexOf('/') + 1)

const isMarkdown = (path: string) => /\.mdx?$/i.test(path)

// SVG is text, read and edited like any other, but looked at drawn. As an <img>, any script in it never runs.
const isSvg = (path: string) => /\.svg$/i.test(path)
const svgUrl = (text: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(text)}`

// ---------- reading and writing ----------

/** A file as far as it has been read. */
export type FileState =
  | { status: 'loading' }
  | { status: 'ready' }
  | { status: 'image' }
  | { status: 'unsupported'; message: string }
  | { status: 'error'; message: string }

/**
 * Reads a file to edit unless it has unsaved changes, which are kept as they are. A file that is not text, or too big,
 * cannot be shown, which is not the same as failing to read it.
 */
export async function loadFile(teamId: string, path: string, signal?: AbortSignal): Promise<FileState> {
  if (isImage(path)) return { status: 'image' }
  if (isDirty(draftAt(teamId, path))) return { status: 'ready' }
  try {
    const { text, hash } = await openProjectFile(teamId, path, signal)
    setDraft(teamId, path, draftOf(text, hash))
    return { status: 'ready' }
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e
    if (e instanceof ApiError && e.code === 'unsupported') return { status: 'unsupported', message: e.message }
    return { status: 'error', message: (e as Error).message }
  }
}

export type SaveOutcome = { ok: true } | { ok: false; conflict: boolean; message: string }

/**
 * Saves a draft against the hash it was read with. A refusal because the file changed or went away elsewhere is a
 * conflict: the draft stays, and nothing is written.
 */
export async function saveDraft(teamId: string, path: string): Promise<SaveOutcome> {
  const d = draftAt(teamId, path)
  if (!d) return { ok: true }
  const sent = d.text
  try {
    const hash = await saveProjectFile(teamId, path, textToSave(d), d.hash)
    markSaved(teamId, path, sent, hash)
    return { ok: true }
  } catch (e) {
    return { ok: false, conflict: e instanceof ApiError && e.code === 'conflict', message: (e as Error).message }
  }
}

/** A file read on a sheet, read again whenever `again` changes. */
function useFile(teamId: string, path: string, again: unknown) {
  const [state, setState] = useState<FileState>({ status: 'loading' })
  const [reads, setReads] = useState(0)
  useEffect(() => {
    const stop = new AbortController()
    setState((s) => (s.status === 'ready' ? s : { status: 'loading' }))
    loadFile(teamId, path, stop.signal).then(setState, () => {})
    return () => stop.abort()
  }, [teamId, path, again, reads])
  return { state, setState, reread: () => setReads((n) => n + 1) }
}

// ---------- the file ----------

/**
 * A file in the company's project as it is on disk: Markdown rendered, other text as it is, a picture shown. Its name
 * is typed over to rename it, and its bin puts it in the Trash; `onMoved` and `onGone` follow it on the sheets.
 */
export function FileDetail({ teamId, path, editing, onEdit, onMoved, onGone, ...h }: Head & {
  teamId: string; path: string; editing: boolean; onEdit: () => void; onMoved?: (path: string) => void; onGone?: () => void
}) {
  const draft = useFileDrafts((s) => s.drafts[draftKey(teamId, path)])
  // read again once a save gives the file a new fingerprint
  const { state, setState } = useFile(teamId, path, draft?.hash)
  // put away with nothing being edited: the next look reads the file afresh
  useEffect(() => () => forgetClean(teamId, path), [teamId, path])
  const name = nameOf(path)
  const unsaved = isDirty(draft)
  const remote = useRemote()
  const [problem, setProblem] = useState('')
  const changes = CHANGES_FILES && !!onMoved && !!onGone
  const trash = async () => {
    setProblem('')
    try {
      await trashProjectEntry(teamId, path)
    } catch (e) {
      return setProblem((e as Error).message)
    }
    followEntry(teamId, path)
    void loadDir(teamId, parentOf(path))
    onGone?.()
  }
  const tools = state.status === 'ready' || changes
  return (
    <>
      {tools && (
        <div className="fx-tools">
          {state.status === 'ready' && <EditTool onClick={onEdit} open={editing} />}
          {changes && <DeleteTool what={tr('檔案')} onConfirm={trash} />}
        </div>
      )}
      <header className="fx-d-head">
        {changes
          ? <>
              <span className="fx-sr"><Heading {...h}>{name}</Heading></span>
              <FileName teamId={teamId} path={path} onMoved={onMoved} onProblem={setProblem} />
            </>
          : <Heading {...h}>{name}</Heading>}
        <p className="fx-d-meta">
          <span className="fx-folder">
            <code>{path}</code>
            {/* on another island Finder would open on that computer's screen */}
            {!remote && <button type="button" className="fx-tool fx-hit fx-folder-open" aria-label={tr('在 Finder 顯示')} title={tr('在 Finder 顯示')} onClick={() => openFolder(teamId, parentOf(path))}>
              <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
                <path d="M1.75 12.5v-9h4.2l1.5 1.75h6.8v7.25z" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
              </svg>
            </button>}
          </span>
          {unsaved && <span className="fx-files-unsaved">{tr('有未儲存的修改')}</span>}
        </p>
        {problem && <p className="fx-field-error" role="alert">{problem}</p>}
      </header>
      <FileBody teamId={teamId} path={path} state={state} text={draft?.base}
        onImageError={() => setState({ status: 'error', message: tr('{name} 讀不到，請到專案資料夾打開', { name }) })} />
    </>
  )
}

/**
 * A file's name, plain until pointed at or typed in, as a chat's is. Enter or leaving it renames the file in its folder,
 * its drafts and its place in the tree going with it; Esc puts the name back.
 */
function FileName({ teamId, path, onMoved, onProblem }: {
  teamId: string; path: string; onMoved: (path: string) => void; onProblem: (message: string) => void
}) {
  const saved = nameOf(path)
  const [draft, setDraft] = useState(saved)
  const busy = useRef(false)
  // Esc: the blur it ends with keeps the name as it was
  const kept = useRef(false)
  useEffect(() => setDraft(saved), [saved])
  const save = async () => {
    const next = draft.trim()
    if (kept.current) {
      kept.current = false
      return
    }
    if (busy.current || next === saved) return setDraft(saved)
    if (!next || next.includes('/')) {
      onProblem(tr('名稱不能有 /'))
      return setDraft(saved)
    }
    busy.current = true
    try {
      const x = await renameProjectEntry(teamId, path, next)
      onProblem('')
      followEntry(teamId, path, x.path)
      void loadDir(teamId, parentOf(path))
      onMoved(x.path)
    } catch (e) {
      onProblem((e as Error).message)
      setDraft(saved)
    } finally {
      busy.current = false
    }
  }
  return (
    <input className="fx-control fx-files-title" aria-label={tr('檔案名稱')} value={draft} spellCheck={false} autoComplete="off" data-esc="box"
      onChange={(e) => setDraft(e.target.value)} onBlur={() => void save()}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && !composing(e.nativeEvent)) e.currentTarget.blur()
        if (e.key === 'Escape') {
          kept.current = true
          setDraft(saved)
          onProblem('')
          // let the next Esc put the sheet away
          e.currentTarget.blur()
        }
      }} />
  )
}

/**
 * What a file sheet shows under its heading. A file that cannot be shown gets one quiet line, not a sheet of paper:
 * the path and the Finder button are already in the heading.
 */
export function FileBody({ teamId, path, state, text, onImageError }: {
  teamId: string; path: string; state: FileState; text?: string; onImageError?: () => void
}) {
  if (state.status === 'unsupported') return <p className="fx-empty">{tr('無法預覽這個檔案')}</p>
  return (
    <div className="fx-doc-note">
      {state.status === 'loading' && <p className="fx-d-text">{tr('讀取中…')}</p>}
      {state.status === 'error' && <p className="fx-d-text" role="alert">{state.message}</p>}
      {state.status === 'image' && <ImagePreview key={`${teamId}:${path}`} src={projectImageUrl(teamId, path)} alt={path} onError={onImageError} />}
      {state.status === 'ready' && text !== undefined && (isMarkdown(path)
        ? <Markdown text={text} project={{ dir: parentOf(path), imageUrl: (p) => projectImageUrl(teamId, p) }} />
        : isSvg(path)
          ? <ImagePreview key={`${teamId}:${path}`} src={svgUrl(text)} alt={path} />
          : <CodeFile path={path} text={text} />)}
    </div>
  )
}

// ---------- editing it ----------

/**
 * A text file being edited. 儲存 saves and puts the sheet away; Command+S saves and stays. Put away unsaved, the draft is
 * kept to come back to; 捨棄修改 drops it.
 */
export function FileEdit({ teamId, path, onDone, ...h }: Head & { teamId: string; path: string; onDone: () => void }) {
  const draft = useFileDrafts((s) => s.drafts[draftKey(teamId, path)])
  const { state, reread } = useFile(teamId, path, null)
  const [saving, setSaving] = useState(false)
  const [problem, setProblem] = useState<{ conflict: boolean; message: string } | null>(null)
  const box = useRef<HTMLTextAreaElement>(null)
  const ready = state.status === 'ready' && !!draft
  useAutoGrow(box, draft?.text ?? '', ready)
  useEffect(() => () => forgetClean(teamId, path), [teamId, path])
  const unsaved = ready && isDirty(draft)

  const save = async (andClose: boolean) => {
    if (saving) return
    if (!unsaved) return andClose && onDone()
    setSaving(true)
    const r = await saveDraft(teamId, path)
    setSaving(false)
    setProblem(r.ok ? null : r)
    if (r.ok && andClose) onDone()
  }
  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    void save(true)
  }
  const onKey = (e: KeyboardEvent) => {
    if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === 's') {
      e.preventDefault()
      void save(false)
    }
  }
  const discard = () => {
    setProblem(null)
    dropDraft(teamId, path)
    reread()
  }

  return (
    <form className="fx-d-form" onSubmit={onSubmit} onKeyDown={onKey}>
      <header className="fx-d-head">
        <Heading {...h}>{tr('編輯 {name}', { name: nameOf(path) })}</Heading>
        <p className="fx-d-meta"><code>{path}</code></p>
      </header>
      {state.status === 'loading' && <p className="fx-d-text">{tr('讀取中…')}</p>}
      {(state.status === 'error' || state.status === 'unsupported') && <p className="fx-d-text" role="alert">{state.message}</p>}
      {/* Markdown is written on paper, as it reads; any other text as code, dark as it is shown */}
      {ready && (isMarkdown(path)
        ? <textarea ref={box} className="fx-control fx-files-text" value={draft.text} spellCheck={false} aria-label={path}
            onChange={(e) => editDraftText(teamId, path, e.target.value)} />
        : <CodeEditor box={box} path={path} value={draft.text} label={path} onChange={(e) => editDraftText(teamId, path, e.target.value)} />)}
      {problem && <p className="fx-field-error" role="alert">{problem.message}</p>}
      {ready && (
        <div className="fx-files-acts">
          <button type="submit" className="fx-save" disabled={saving}>{saving ? tr('儲存中…') : tr('儲存')}</button>
          {/* changed elsewhere: reading it again is how to go on, and it drops what was typed, as 捨棄修改 does */}
          {problem?.conflict
            ? <button type="button" className="fx-save fx-plain" disabled={saving} onClick={discard}>{tr('重新讀取')}</button>
            : unsaved && <button type="button" className="fx-save fx-plain" disabled={saving} onClick={discard}>{tr('捨棄修改')}</button>}
        </div>
      )}
    </form>
  )
}

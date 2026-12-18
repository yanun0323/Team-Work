import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { AskBox, ChatFoot, ChatId, ChatSheet, CompactLine, ContextUse, HandoffLine, NoteName, passedTo, SentTo, ToolLine, WritingBubble } from './ChatSheet'
import { SaidContext } from './Said'
import { Markdown } from './Markdown'
import { useStore } from './core/store'
import { STAFFING_ID, type Chat, type ChatMessage } from './core/domain/types'
import * as sim from './core/domain/sim'

it('opens the sheet of each one a message is sent to, while they are still in the company', () => {
  const look = Object.values(useStore.getState().world.replicas)[0].look
  const people = [{ id: 'a', name: 'Ann', look }, { id: 'b', name: 'Bo', look }]
  const html = renderToStaticMarkup(
    <SaidContext.Provider value={{ person: () => {}, canPerson: (id) => id === 'a' }}><SentTo people={people} /></SaidContext.Provider>)
  expect(html).toMatch(/<button type="button" class="fx-room-to-one fx-hit">.*Ann<\/button>/)
  expect(html).toMatch(/<span class="fx-room-to-one">.*Bo<\/span>/)
})

it('shows the chat id as a button that copies it', () => {
  const html = renderToStaticMarkup(<ChatId id="chat-7" />)
  expect(html).toContain('type="button"')
  expect(html).toContain('aria-label="複製對話 ID"')
  expect(html).toContain('>chat-7</button>')
})

it('draws where the earlier conversation was summed up as a divider, not a tool line', () => {
  expect(renderToStaticMarkup(<CompactLine />)).toBe('<li class="fx-room-handoff">已整理較早的對話</li>')
})

it('says the earlier chat is being summed up in place of the dots, and of what was written so far', () => {
  expect(renderToStaticMarkup(<WritingBubble />)).toContain('fx-chat-dots')
  expect(renderToStaticMarkup(<WritingBubble live="寫到一半" />)).toBe('<div class="fx-chat-bubble" aria-hidden="true">寫到一半</div>')
  expect(renderToStaticMarkup(<WritingBubble compacting />)).toBe('<p class="fx-chat-bubble">正在整理較早的對話…</p>')
  expect(renderToStaticMarkup(<WritingBubble compacting live="寫到一半" />)).toBe('<p class="fx-chat-bubble">正在整理較早的對話…</p>')
})

it('shows a picture image_gen saved without the path it was saved to', () => {
  expect(renderToStaticMarkup(<ToolLine text="read_file a.txt" />)).toBe('<li class="fx-room-tool"><code>read_file a.txt</code></li>')
  expect(renderToStaticMarkup(<ToolLine text="design/a.png" images={[<i key={0}>a.png</i>]} />))
    .toBe('<li class="fx-room-tool"><div class="fx-chat-images fx-room-tool-images"><i>a.png</i></div></li>')
})

it('draws a handoff as a divider that opens the chat it came from, unless that is gone', () => {
  const h = { before: 2, replicaId: 'r', name: 'Ada', chatId: 'chat-7' }
  const line = (gone: boolean) => renderToStaticMarkup(<HandoffLine handoff={h} to="Bea" gone={gone} open={false} onOpen={() => {}} />)
  expect(line(false)).toBe('<li class="fx-room-handoff"><button type="button" class="fx-hit" aria-expanded="false">從 chat-7 交給 Bea</button></li>')
  expect(line(true)).toBe('<li class="fx-room-handoff">從 chat-7 交給 Bea</li>')
  // one kept from before the chat it came from was recorded says who had it
  expect(renderToStaticMarkup(<HandoffLine handoff={{ ...h, chatId: undefined }} to="Bea" gone={false} open={false} onOpen={() => {}} />)).toBe('<li class="fx-room-handoff">Ada 交給 Bea</li>')
})

it('shows under the box how much the next call sends, of what the model can read', () => {
  const w = useStore.getState().world
  w.providers.ctx = { id: 'ctx', name: 'C', kind: 'openai', baseUrl: '', auth: { kind: 'apiKey', keyHint: 'x' }, models: ['ctx-model'] }
  // the server render reads the store's initial state
  Object.assign(useStore.getInitialState(), useStore.getState())
  const chat: Chat = { id: 'c', teamId: 't', replicaId: 'r', name: 'R', look: Object.values(w.replicas)[0].look, model: 'ctx-model', tokens: 9, context: 123_456, messages: [], createdAt: 0 }
  try {
    expect(renderToStaticMarkup(<ContextUse chat={chat} />)).toBe('<p class="fx-room-context">123,456 / 1,000,000</p>')
    expect(renderToStaticMarkup(<ContextUse chat={{ ...chat, context: undefined }} />)).toContain('>0 / 1,000,000<')
    // the chat's id sits before it, on the same line under the box
    const foot = renderToStaticMarkup(<ChatFoot chat={{ ...chat, id: 'chat-42' }} />)
    expect(foot).toMatch(/^<div class="fx-room-foot fx-room-say-wide"><button[^>]*>chat-42<\/button><p class="fx-room-context">123,456 \/ 1,000,000<\/p><\/div>$/)
  } finally {
    delete w.providers.ctx
  }
})

it('folds a question\'s options away under who asked, and opens them again', () => {
  const look = Object.values(useStore.getState().world.replicas)[0].look
  const open = renderToStaticMarkup(<AskBox to={{ name: 'Ann', look }} options={['A', 'B']} folded={false} onFold={() => {}} onPick={() => {}} onSkip={() => {}} />)
  expect(open).toMatch(/<button type="button" class="fx-room-to fx-room-fold" aria-expanded="true">直接回答.*Ann/)
  expect(open).toContain('<button type="button" class="fx-choice">A</button><button type="button" class="fx-choice">B</button>')
  const folded = renderToStaticMarkup(<AskBox to={{ name: 'Ann', look }} options={['A', 'B']} folded onFold={() => {}} onPick={() => {}} onSkip={() => {}} />)
  expect(folded).toContain('aria-expanded="false"')
  expect(folded).not.toContain('fx-choice')
  // the question can be set aside unanswered, folded or not
  expect(open).toContain('<button type="button" class="fx-room-skip">略過</button>')
  expect(folded).toContain('<button type="button" class="fx-room-skip">略過</button>')
  // with nobody to name, the switch still says what it folds
  expect(renderToStaticMarkup(<AskBox options={['A']} folded={false} onFold={() => {}} onPick={() => {}} onSkip={() => {}} />)).toContain('aria-expanded="true">選項<svg')
})

it('shows as a mention in a reply only the colleague it passes the floor to', () => {
  const people = [{ id: 'a', name: 'Ada' }, { id: 'b', name: 'Bea' }]
  const said = (m: ChatMessage) => renderToStaticMarkup(<Markdown text={m.text} people={passedTo(m, people)} />)
  const pass = said({ at: 0, from: 'agent', by: 'a', text: '@Bea 請核對 @Ada 的選項', mentions: ['b'] })
  expect(pass).toContain('<span class="fx-said fx-said-person">@Bea</span>')
  expect(pass.match(/fx-said-person/g)).toHaveLength(1)
  // a name said in passing calls nobody, so it stays words
  expect(said({ at: 0, from: 'agent', by: 'a', text: '等 @Bea 確認' })).not.toContain('fx-said')
})

it('shows whose a note is only when its colour is shared, and reads it out either way', () => {
  expect(renderToStaticMarkup(<NoteName name="Ada" shown={false} />)).toBe('<span class="fx-sr">Ada：</span>')
  expect(renderToStaticMarkup(<NoteName name="Ada" shown />)).toBe('<span class="fx-chat-name">Ada<span class="fx-sr">：</span></span>')
})

it('names the original speakers on copied meeting notes, not the employee taking over', () => {
  const w = useStore.getState().world
  const meeting = Object.values(w.chats).find((c) => c.guests && c.guests.length >= 2)!
  const [guest, to] = meeting.guests!
  const id = 'copied-meeting'
  w.chats[id] = {
    id, teamId: meeting.teamId, ...to, createdAt: 0, tokens: 0,
    handoffs: [{ before: 2, replicaId: meeting.replicaId, name: meeting.name, chatId: meeting.id }],
    messages: [{ at: 0, from: 'agent', by: guest.replicaId, text: '來賓的回答' },
      { at: 1, from: 'agent', by: meeting.replicaId, text: '主持人的回答' },
      { at: 2, from: 'agent', by: to.replicaId, text: '接手後的回答' }],
  }
  Object.assign(useStore.getInitialState(), useStore.getState())
  const none = () => {}
  try {
    const html = renderToStaticMarkup(
      <ChatSheet id={id} teamId={meeting.teamId} title={{ current: null }} tid="t" crewOpen={false} onCrew={none} onFile={none} onSkill={none}
        image={null} onImage={none} onHandOff={none} chat={null} onOpenChat={none} made={null} onOpenMade={none} onProvider={none} onGoneChat={none} />)
    const labels = [...html.matchAll(/class="fx-chat-bubble"><span class="(fx-chat-name|fx-sr)">([^<：]+)/g)]
    expect(labels.map((m) => m.slice(1))).toEqual([['fx-chat-name', guest.name], ['fx-chat-name', meeting.name], ['fx-sr', to.name]])
  } finally {
    delete w.chats[id]
  }
})

it('starts a new chat with the employee it was opened for picked, when they can work there', () => {
  const w = useStore.getState().world
  const team = Object.values(w.teams)[0]
  const own = Object.values(w.replicas).find((r) => r.teamId === team.id)!
  const other = Object.values(w.replicas).find((r) => r.teamId !== team.id && r.teamId !== STAFFING_ID)!
  const hal = sim.hire(w, STAFFING_ID, own.blueprintId, 'Hal', undefined, { model: 'fake', effort: 'default' })
  Object.assign(useStore.getInitialState(), useStore.getState())
  const none = () => {}
  const bar = (pick?: string) => {
    const html = renderToStaticMarkup(
      <ChatSheet pick={pick} teamId={team.id} title={{ current: null }} tid="t" crewOpen={false} onCrew={none} onFile={none} onSkill={none}
        image={null} onImage={none} onHandOff={none} chat={null} onOpenChat={none} made={null} onOpenMade={none} onProvider={none} onGoneChat={none} />)
    return html.slice(html.indexOf('class="fx-room-bar"'), html.indexOf('class="fx-room-send"'))
  }
  try {
    expect(bar()).not.toContain('Hal')
    expect(bar(hal.id)).toContain('Hal')
    // one who cannot work in this company is not picked
    expect(bar(other.id)).toBe(bar())
  } finally {
    delete w.replicas[hal.id]
  }
})

it("writes in one card: an airport chat picks what it runs on in its bar, a company's who it is with", () => {
  const w = useStore.getState().world
  const none = () => {}
  const sheet = (id: string | undefined, teamId: string) => renderToStaticMarkup(
    <ChatSheet id={id} teamId={teamId} title={{ current: null }} tid="t" crewOpen={false} onCrew={none} onFile={none} onSkill={none}
      image={null} onImage={none} onHandOff={none} chat={null} onOpenChat={none} made={null} onOpenMade={none} onProvider={none} onGoneChat={none} />)
  const bar = (html: string) => html.slice(html.indexOf('class="fx-room-bar"'), html.indexOf('class="fx-room-send"'))
  const company = Object.values(w.chats).find((c) => c.teamId && w.replicas[c.replicaId] && !c.history)
  const airport = Object.values(w.chats).find((c) => !c.teamId && !c.history)
  expect(company && airport).toBeTruthy()
  const mine = sheet(company!.id, company!.teamId)
  expect(mine).toContain('class="fx-room-card')
  expect(mine).toContain('class="fx-room-bar"')
  // what it runs on is the employee's own, not picked in the box
  expect(mine).not.toContain('aria-label="模型：')
  // a chat under way, with one employee or several, is headed by its name and tokens alone: no face, no model
  const alone = Object.values(w.chats).find((c) => c.teamId && w.replicas[c.replicaId] && !c.history && !c.guests?.length)!
  const meeting = Object.values(w.chats).find((c) => c.teamId && !c.history && c.guests?.length)!
  for (const c of [alone, meeting]) {
    const html = sheet(c.id, c.teamId)
    const top = html.slice(html.indexOf('class="fx-room-top"'), html.indexOf('fx-room-scroll'))
    expect(top).toMatch(/^class="fx-room-top"><span class="fx-sr"><h2[^>]*>[^<]*<\/h2><\/span><input class="fx-control fx-room-title"[^>]*>(<span class="fx-room-tokens">[\d,]+ Token<\/span>)?<\/div>/)
    expect(html).not.toContain('fx-room-head')
    expect(html.match(/fx-room-title/g)).toHaveLength(1)
  }
  // in the bar: the one employee by name, opening their sheet, then what they run on; a meeting's chair stamped, to pick another
  const r = w.replicas[alone.replicaId]
  expect(bar(sheet(alone.id, alone.teamId))).toMatch(new RegExp(`<button type="button" class="fx-room-mind fx-hit" aria-expanded="false"><svg class="pixel-face".*<span class="fx-room-mind-text">${r.name}</span></button><span class="fx-room-mind-note">${r.model} · [^<]+</span>`))
  const chairing = bar(sheet(meeting.id, meeting.teamId))
  expect(chairing).toContain(`aria-label="更換主持人：${w.replicas[meeting.replicaId].name}"`)
  expect(chairing).toContain('<span class="fx-pill fx-chair">主持人</span>')
  // a new one picks who it is with in the bar, with 多人對話 beside, and nothing above the chat but its heading
  const fresh = sheet(undefined, company!.teamId)
  expect(bar(fresh)).toContain('class="fx-room-who"')
  expect(bar(fresh)).toContain('多人對話')
  expect(fresh).not.toContain('fx-room-head')
  const theirs = sheet(airport!.id, '')
  expect(theirs).toContain(`aria-label="模型：${airport!.model}"`)
  expect(theirs).toContain('aria-label="思考等級：')
  // no longer in drop-downs over the chat
  expect(theirs).not.toContain('fx-room-picks')
  expect(theirs.indexOf('fx-room-mind')).toBeGreaterThan(theirs.indexOf('<textarea'))
})

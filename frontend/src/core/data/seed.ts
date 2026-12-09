// Fake starting world: two companies with their employees, and chats under way in them and at the airport.

import { mockThinking } from '../../providers'
import { installPresets } from './presets'
import { mockText } from './mockText'
import { adoptSources, AIRPORT_STAFF_LOOK, createTeam, hire, remember, tick } from '../domain/sim'
import type { Blueprint, GitSource, Locale, Look, ModelProvider, Replica, World } from '../domain/types'

const look = (shirt: string, pants: string, extra: Look['extra']): Look => ({
  skin: '#f2c9a0', hair: '#2b1d14', shirt, pants, extra,
})

/** A public GitHub repo at a version, reached and up to date unless `extra` says otherwise. */
const git = (repo: string, ref: string, commit: string, extra: Partial<GitSource> = {}): GitSource => ({
  kind: 'git', repo: `https://github.com/${repo}`, ref, commit, latestRef: ref, latest: commit, private: false,
  upstream: true, ...extra,
})

/** The sample world's words in one of its languages: every text below comes in both. */
type Pick = <T>(zh: T, en: T) => T
const inLanguage = (language: Locale): Pick => (zh, en) => mockText(language, zh, en)

const providers = (L: Pick): ModelProvider[] => ([
  { id: 'mp-anthropic', name: L('Claude 訂閱', 'Claude subscription'), kind: 'anthropic', auth: { kind: 'subscription', signedIn: true }, baseUrl: '', models: ['claude-opus-5-5', 'claude-sonnet-5', 'claude-haiku-5'] },
  { id: 'mp-openai', name: 'OpenAI', kind: 'openai', baseUrl: '', auth: { kind: 'apiKey', keyHint: 'x9Lm' }, models: ['gpt-5.5', 'gpt-5.5-codex'] },
  { id: 'mp-google', name: 'Google', kind: 'google', baseUrl: '', auth: { kind: 'apiKey', keyHint: 'c3Vd' }, models: ['gemini-3-pro'] },
  { id: 'mp-deepseek', name: 'DeepSeek', kind: 'compatible', baseUrl: 'https://api.deepseek.com/v1', auth: { kind: 'apiKey', keyHint: '0f4e' }, models: ['deepseek-v4'] },
] as ModelProvider[]).map((p) => ({ ...p, thinking: mockThinking(p.kind, p.models) }))

const blueprints = (L: Pick): Blueprint[] => [
  {
    id: 'bp-researcher', name: 'Researcher',
    source: git('acme/agent-blueprints', 'v1.4.0', '3f9a2c1', { update: { at: 0, ok: true } }),
    prompt: L('你是研究員。先讀現有資料，再比較方案，結論要附來源。', 'You are a researcher. Read what exists first, then compare options; cite sources for your conclusions.'),
    comment: L('適合長篇閱讀，建議用上下文長的模型。', 'Suited to long reading; a model with a long context works best.'),
    skills: [
      { source: null, include: ['literature-review'], exclude: [] },
      { source: git('anthropics/skills', 'main', '8d21f7a', { update: { at: 0, ok: true } }), include: ['web-search', 'summarize'], exclude: [] },
    ],
    tools: ['readFile', 'webSearch'],
    look: look('#4f7cff', '#2d3550', 'glasses'),
  },
  {
    id: 'bp-developer', name: 'Developer',
    // a newer version is out and has not been taken yet
    source: git('acme/agent-blueprints', 'v2.1.0', 'a71c09e', { latestRef: 'v2.2.0', latest: 'c04d5b8' }),
    prompt: L('你是工程師。小步提交，每次提交前跑測試。', 'You are an engineer. Commit in small steps and run the tests before each commit.'),
    comment: '',
    skills: [
      { source: null, include: ['tdd'], exclude: [] },
      // the last update failed, so the older version is still in use
      { source: git('acme/go-skills', 'v1.2.0', '51be0d3', { latestRef: 'v1.3.0', latest: 'e9a4c27', update: { at: 0, ok: false, error: L('新版本缺少 SKILL.md', 'The new version has no SKILL.md') } }), include: null, exclude: [] },
      // the repo was renamed or deleted
      { source: git('frontend-guild/react-skills', 'v0.8.0', '7c3e912', { upstream: false, update: { at: 0, ok: false, error: L('找不到上游', 'Upstream not found') } }), include: ['react'], exclude: [] },
    ],
    tools: ['readFile', 'writeFile', 'runCommand'],
    look: look('#2fb37a', '#30343c', 'headset'),
  },
  {
    id: 'bp-writer', name: 'Writer',
    // written by hand; the fields below are what this says
    source: {
      kind: 'yaml',
      text: [
        'name: Writer',
        L('prompt: 你是寫作者。先寫一句話結論，避免術語。', 'prompt: You are a writer. Lead with a one-line conclusion and avoid jargon.'),
        L('comment: 中文長文建議搭配 Claude 系列模型。', 'comment: Claude models suit long Chinese writing.'),
        'skills:',
        '  - path: ~/.agents/skills/',
        '    include: [writing-for-agents]',
        '  - repo: mho-dev/readme-skills',
        '    ref: v0.3.1',
        '    exclude: [readme-badges]',
        'tools: [read_file, write_file]',
        '',
      ].join('\n'),
    },
    prompt: L('你是寫作者。先寫一句話結論，避免術語。', 'You are a writer. Lead with a one-line conclusion and avoid jargon.'),
    comment: L('中文長文建議搭配 Claude 系列模型。', 'Claude models suit long Chinese writing.'),
    skills: [
      { source: { kind: 'local', path: '~/.agents/skills/' }, include: ['writing-for-agents'], exclude: [] },
      { source: git('mho-dev/readme-skills', 'v0.3.1', '2aa90f4'), include: null, exclude: ['readme-badges'] },
    ],
    tools: ['readFile', 'writeFile'],
    look: look('#f2a23a', '#5a4632', 'none'),
  },
  {
    id: 'bp-reviewer', name: 'Reviewer',
    source: git('acme/private-blueprints', 'v0.9.2', '9b2e441', { private: true, update: { at: 0, ok: true } }),
    prompt: L('你是審查者。先找會出錯的地方，風格問題列為建議。', 'You are a reviewer. Look for what will break first; list style issues as suggestions.'),
    comment: L('建議搭配 GPT 系列模型。', 'GPT models work best.'),
    skills: [
      { source: null, include: ['ponytail-review'], exclude: [] },
      { source: git('a11y-collective/skills', 'v3.0.0', 'f01b6d2', { update: { at: 0, ok: true } }), include: ['better-accessibility'], exclude: [] },
    ],
    tools: ['readFile', 'runCommand'],
    look: look('#d9534f', '#2b2b2b', 'cap'),
  },
]

/** The sample world, written in `language`; both run the same, with the same random draws. */
export function seedWorld(language: Locale = 'zh'): World {
  const L = inLanguage(language)
  const BLUEPRINTS = blueprints(L)
  const w: World = {
    now: 0, seq: 100, language, teams: {}, providers: {}, blueprints: {}, sources: {}, replicas: {}, chats: {},
    nextDriftAt: 75, rng: 20261028, events: [],
  }
  for (const p of providers(L)) w.providers[p.id] = structuredClone(p)
  for (const bp of BLUEPRINTS) w.blueprints[bp.id] = structuredClone(bp)
  adoptSources(w)

  // ---------- team 1: web shop ----------
  const shop = createTeam(w, {
    name: L('Acme 網路商店', 'Acme Store'), folder: '~/code/acme-shop', targetBranch: 'main',
    branches: ['main', 'develop', 'release/2.3'], initializedGit: false,
  })
  shop.prompt = L(
    '這是 Acme 的線上商店，前端用 React，後端用 Node.js。\n- 改動要附測試。\n- 介面文字用繁體中文。\n- 不要動 release/ 開頭的分支。',
    'This is Acme\'s online store: React on the frontend, Node.js on the backend.\n- Changes come with tests.\n- Interface text is in English.\n- Leave branches starting with release/ alone.',
  )
  const mira = hire(w, shop.id, 'bp-researcher', 'Mira', { ...BLUEPRINTS[0].look, hair: '#8a3b2a' }, { model: 'claude-opus-5-5' })
  const theo = hire(w, shop.id, 'bp-researcher', 'Theo', { ...BLUEPRINTS[0].look, skin: '#c68a5a', hair: '#1c1c1c' }, { model: 'claude-opus-5-5' })
  const kai = hire(w, shop.id, 'bp-developer', 'Kai', { ...BLUEPRINTS[1].look, skin: '#e0ac7e' }, { model: 'gpt-5.5-codex' })
  const juno = hire(w, shop.id, 'bp-developer', 'Juno', { ...BLUEPRINTS[1].look, hair: '#c99a4a' }, { model: 'gpt-5.5-codex' })
  const ivy = hire(w, shop.id, 'bp-writer', 'Ivy', { ...BLUEPRINTS[2].look, skin: '#8d5a3b', hair: '#1c1c1c' }, { model: 'claude-sonnet-5' })
  const rex = hire(w, shop.id, 'bp-reviewer', 'Rex', { ...BLUEPRINTS[3].look, hair: '#5a3a22' }, { model: 'gpt-5.5' })
  remember(w, mira.id, L('使用者偏好先看一句話結論，再看細節。', 'The user likes a one-line conclusion first, then the details.'), 'chat', true)
  remember(w, mira.id, L('專案的 UI 元件都在 src/components，樣式用 CSS Modules。', 'UI components live in src/components and use CSS Modules.'), 'chat')
  remember(w, kai.id, L('src/legacy/ 不要改，之後會整個移除。', 'Leave src/legacy/ alone; it will be removed.'), 'user')
  remember(w, kai.id, L('測試指令是 npm test，快照過期要先確認再用 -u 更新。', 'Tests run with npm test; check an out-of-date snapshot before updating it with -u.'), 'chat')
  remember(w, rex.id, L('公司規定 PR 不能有 console.log。', 'Company rule: no console.log in a PR.'), 'user')

  // ---------- team 2: docs site ----------
  const docs = createTeam(w, {
    name: L('產品文件網站', 'Product Docs'), folder: '~/code/docs-site', targetBranch: 'master', branches: ['master'], initializedGit: true,
  })
  const ada = hire(w, docs.id, 'bp-writer', 'Ada', { ...BLUEPRINTS[2].look, hair: '#d9d4c7' }, { model: 'claude-sonnet-5' })
  const leo = hire(w, docs.id, 'bp-reviewer', 'Leo', { ...BLUEPRINTS[3].look, skin: '#e0ac7e' }, { model: 'gpt-5.5' })

  // some time in use, so the chats below are not the island's first moment
  for (let i = 0; i < 400; i++) tick(w, 0.5)

  // a meeting under way: @All, the chair alone, someone mentioned in, and the chair's question waiting on the user
  const said = (by: string, text: string) => ({ at: w.now, from: 'agent' as const, by, text })
  const asked = (text: string, mentions?: string[]) => ({ at: w.now, from: 'user' as const, text, ...(mentions ? { mentions } : {}) })
  const guest = (r: Replica) => ({ replicaId: r.id, name: r.name, look: r.look, model: r.model })
  w.chats['chat-meeting'] = {
    id: 'chat-meeting', teamId: shop.id, replicaId: mira.id, name: mira.name, look: mira.look, model: mira.model,
    title: L('結帳頁改版討論', 'Checkout redesign'), tokens: 18400, createdAt: w.now, unread: true,
    guests: [guest(kai), guest(ivy), guest(rex)],
    joins: [{ before: 6, replicaId: rex.id, name: rex.name }],
    messages: [
      asked(L('@All 結帳頁想改成單頁，大家怎麼看？', '@All We want checkout on one page. What do you all think?'), [kai.id, ivy.id, mira.id]),
      said(kai.id, L('前端可以做，地址和付款拆成兩個區塊，同一頁展開就好。大約三天。', 'The frontend can do it: address and payment as two sections that open on one page. About three days.')),
      said(ivy.id, L('文案要重寫，錯誤訊息也要跟著改，我可以同步進行。', 'The copy needs rewriting, and the error messages too. I can do that alongside.')),
      said(mira.id, L('整理一下：前端三天，文案同步。風險在付款失敗的流程，要先確認。', 'To sum up: three days of frontend, copy alongside. The risk is a failed payment; check that first.')),
      asked(L('付款失敗現在會怎樣？', 'What happens now when a payment fails?')),
      said(mira.id, L('目前會跳回購物車，填過的地址會不見。單頁之後可以留在原地重試。', 'It goes back to the cart and the address is lost. On one page you could retry where you are.')),
      asked(L('@Rex 你也看一下風險', '@Rex Take a look at the risk too'), [rex.id]),
      said(rex.id, L('付款重試要防重複扣款，後端要加冪等鍵（同一筆請求只處理一次）。', 'A retry must not charge twice: the backend needs an idempotency key (each request handled only once).')),
      asked(L('那要先做哪一個？', 'So which comes first?')),
      said(mira.id, L('你想先做哪一個？', 'Which do you want first?')),
    ],
    speaker: mira.id,
    question: { options: L(['先做前端', '先做後端的冪等鍵'], ['The frontend first', 'The backend idempotency key first']) },
  }

  // the airport staff, asked how to set something up
  w.chats['chat-airport'] = {
    id: 'chat-airport', teamId: '', replicaId: '', name: '', look: AIRPORT_STAFF_LOOK, model: mira.model,
    title: L('新增測試員工', 'A tester for the shop'), tokens: 6200, createdAt: w.now,
    messages: [
      asked(L('我想在 Acme 網路商店加一個專門檢查改動、跑測試的員工，要怎麼做？', 'I want an employee at Acme Store who only checks changes and runs the tests. How do I do that?')),
      said('', L(
        '先有一份員工藍圖，再用它新增員工：\n1. 機場的「員工藍圖」已經有「審查與測試」，可以直接用。\n2. 打開 Acme 網路商店的「員工」頁籤，按新增員工，選這份藍圖。\n\n要我幫你把「每次改動都要附測試」寫進藍圖嗎？',
        'First there is a blueprint, then you hire from it:\n1. The airport\'s Blueprints already has Review & QA, which you can use.\n2. Open Acme Store\'s Employees tab, press New employee and pick that blueprint.\n\nShall I add "every change comes with tests" to the blueprint for you?',
      )),
    ],
  }

  // a chat in the docs company, read, with Leo checking Ada's page
  w.chats['chat-docs'] = {
    id: 'chat-docs', teamId: docs.id, replicaId: ada.id, name: ada.name, look: ada.look, model: ada.model,
    title: L('新增快速開始頁', 'A quick start page'), tokens: 9100, createdAt: w.now,
    guests: [guest(leo)],
    messages: [
      asked(L('幫我寫一頁快速開始，讓人五分鐘內跑起第一個範例。', 'Write a quick start page that gets the first example running in five minutes.')),
      said(ada.id, L('寫好了，放在 docs/quick-start.md：安裝、建立專案、跑第一個範例，共三步。', 'Done, in docs/quick-start.md: install, make a project, run the first example. Three steps.')),
      asked(L('@Leo 幫忙看一下', '@Leo Have a look'), [leo.id]),
      said(leo.id, L('照著跑過一次，第二步少了 cd 進資料夾，其他沒問題。', 'Ran through it once: step two is missing the cd into the folder; the rest works.')),
      said(ada.id, L('已補上 cd 那一行。', 'Added the cd line.')),
    ],
  }

  // a chat at the shop, the reply on its way
  w.chats['chat-cart'] = {
    id: 'chat-cart', teamId: shop.id, replicaId: kai.id, name: kai.name, look: kai.look, model: kai.model,
    title: L('購物車數量不會更新', 'Cart count does not update'), tokens: 4300, createdAt: w.now,
    messages: [
      asked(L('加入商品後，右上角的數量要重新整理才會變，幫我修。', 'After adding an item, the count at the top right only changes after a reload. Please fix it.')),
    ],
    replyAt: w.now + 30,
  }
  void juno; void theo

  installPresets(w)

  w.events = []
  return w
}

import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { Brand, QuotaList, UsageRing, balanceText, clockText, leftOf, levelOf, resetText } from './Brand'
import type { ModelProvider } from './core/domain/types'

// as in the Mac app, which can check for updates
vi.mock('./update', async (original) => ({ ...(await original<typeof import('./update')>()), CAN_CHECK: true }))

it('turns the ↻ while the app checks for an update, even one it has found before', () => {
  const g = globalThis as { twUpdate?: boolean; twChecking?: boolean }
  g.twUpdate = true
  g.twChecking = true
  try {
    const html = renderToStaticMarkup(<Brand />)
    expect(html).toContain('class="fx-brand-check" aria-busy="true" aria-label="正在檢查更新"')
    expect(html).not.toContain('fx-brand-update')
  } finally {
    delete g.twUpdate
    delete g.twChecking
  }
})

it('shows the clock in place of a title, and names the app only for a screen reader', () => {
  const html = renderToStaticMarkup(<Brand />)
  expect(html).toContain('<h1 class="fx-sr">Team Work</h1>')
  expect(html).not.toContain('wordmark')
  expect(html).toContain('class="fx-brand-time"')
})

it('shows the version as plain text, a ↻ to check now, and a red ! in its place once the app has found an update', () => {
  const html = renderToStaticMarkup(<Brand />)
  expect(html).toMatch(/<small class="fx-brand-version">v\d+\.\d+\.\d+( \(\w+\))?<\/small>/)
  expect(html).toContain('class="fx-brand-check" aria-busy="false" aria-label="檢查新版本"')
  expect(html).not.toContain('fx-brand-update')
  const g = globalThis as { twUpdate?: boolean }
  g.twUpdate = true
  try {
    const found = renderToStaticMarkup(<Brand />)
    expect(found).toContain('class="fx-brand-update" aria-label="有新版本"')
    expect(found).not.toContain('fx-brand-check')
  } finally {
    delete g.twUpdate
  }
})

it('shows the time on a 24-hour clock and the date with its weekday', () => {
  const at = new Date(2026, 9, 31, 0, 5)
  expect(clockText(at, 'zh')).toEqual({ time: '00:05', date: '2026/10/31（週六）' })
  expect(clockText(at, 'en').time).toBe('00:05')
})

const sub = (id: string, name: string): ModelProvider => ({ id, name, kind: 'anthropic', auth: { kind: 'subscription', signedIn: true }, baseUrl: '', models: [] })
const key = (id: string, name: string): ModelProvider => ({ id, name, kind: 'compatible', auth: { kind: 'apiKey', keyHint: '1234' }, baseUrl: '', models: [] })

it('shows a subscription as two rings and an API key as its balance', () => {
  const html = renderToStaticMarkup(
    <QuotaList now={0} providers={[sub('a', 'Claude'), key('b', 'DeepSeek'), key('c', 'OpenAI')]} quotas={{ a: { fiveHour: 49.6, weekly: 12 }, b: { balance: 110, currency: 'CNY' } }} />,
  )
  expect(html.indexOf('Claude')).toBeLessThan(html.indexOf('DeepSeek'))
  // what is left, not what is used: 100 - 49.6 and 100 - 12
  expect(html).toContain('<span>50</span>')
  expect(html).toContain('<span>88</span>')
  expect(html).not.toContain('50%<')
  expect(html).toContain('>110.00 CNY<')
  expect(html).toContain('<span class="fx-quota-balance">110.00 CNY</span>')
})

it('leaves out an API key whose balance is unknown, but keeps a subscription without numbers', () => {
  const html = renderToStaticMarkup(<QuotaList now={0} providers={[sub('a', 'Claude'), key('c', 'OpenAI')]} quotas={{}} />)
  expect(html).toContain('Claude')
  expect(html).not.toContain('OpenAI')
  expect(html).not.toContain('fx-quota-balance')
  expect(renderToStaticMarkup(<QuotaList now={0} providers={[key('c', 'OpenAI')]} quotas={{}} />)).toBe('')
})

it('lists providers by name, and those with the same name in the order they were made', () => {
  // ids end in a running number, so mp-476 was made before mp-57 though it sorts after it as text
  const html = renderToStaticMarkup(
    <QuotaList now={0} providers={[sub('mp-72', 'Claude'), sub('mp-57', 'ChatGPT'), key('mp-476', 'Deep Seek'), sub('mp-80', 'Claude')]} quotas={{ 'mp-476': { balance: 4 }, 'mp-72': { weekly: 10 }, 'mp-80': { weekly: 30 } }} />,
  )
  const at = (s: string) => html.indexOf(s)
  expect(at('ChatGPT')).toBeLessThan(at('Claude'))
  expect(at('Claude')).toBeLessThan(at('Deep Seek'))
  expect(at('<span>90</span>')).toBeLessThan(at('<span>70</span>'))
  expect(at('<span>70</span>')).toBeLessThan(at('Deep Seek'))
})

it('greys out a ring with no number', () => {
  const html = renderToStaticMarkup(<UsageRing now={0} label={(a) => a} />)
  expect(html).not.toContain('fx-ring-fill')
  expect(html).toContain('>-<')
})

it('turns the share used into the share left, kept within 0 to 100', () => {
  expect(leftOf(undefined)).toBeUndefined()
  expect(leftOf(0)).toBe(100)
  expect(leftOf(25)).toBe(75)
  expect(leftOf(120)).toBe(0)
  expect(leftOf(-5)).toBe(100)
})

it('colours a ring green over half, amber from 20 to 50, red below 20', () => {
  expect([100, 50.5, 50, 20, 19.5, 0].map(levelOf)).toEqual(['ok', 'ok', 'low', 'low', 'out', 'out'])
  expect(renderToStaticMarkup(<UsageRing left={75} now={0} label={(a) => a} />)).toContain('fx-ring-ok')
  expect(renderToStaticMarkup(<UsageRing left={35} now={0} label={(a) => a} />)).toContain('fx-ring-low')
  expect(renderToStaticMarkup(<UsageRing left={10} now={0} label={(a) => a} />)).toContain('fx-ring-out')
})

it('leaves a used-up ring empty', () => {
  const html = renderToStaticMarkup(<UsageRing left={0} now={0} label={(a) => a} />)
  expect(html).not.toContain('fx-ring-fill')
  expect(html).toContain('<span>0</span>')
})

it('shows nothing without providers', () => {
  expect(renderToStaticMarkup(<QuotaList now={0} providers={[]} quotas={{}} />)).toBe('')
})

it('writes a balance with its currency, or a bare dash', () => {
  expect(balanceText({ balance: 12.5, currency: 'USD' })).toBe('12.50 USD')
  expect(balanceText(undefined)).toBe('-')
  expect(balanceText({})).toBe('-')
})

it('puts the time left under each ring, and says it in words', () => {
  const now = 1_000_000
  const html = renderToStaticMarkup(
    <QuotaList now={now} providers={[sub('a', 'Claude')]} quotas={{ a: { fiveHour: 70, fiveHourResetAt: now + 2 * 3600 + 13 * 60, weekly: 12 } }} />,
  )
  expect(html).toContain('<small aria-hidden="true">2h13m</small>')
  expect(html).toContain('aria-label="5 小時剩餘 30%，2 小時 13 分鐘後重置"')
  // no time for the weekly limit: its place stays empty, not '-'
  expect(html).toContain('<small aria-hidden="true"></small>')
})

it('writes the time left in its two largest units', () => {
  const now = 1_000_000
  expect(resetText(now, now + 42 * 60)).toBe('42m')
  expect(resetText(now, now + 30)).toBe('1m')
  expect(resetText(now, now + 3 * 3600)).toBe('3h')
  expect(resetText(now, now + 3 * 3600 + 12 * 60 + 5)).toBe('3h13m')
  expect(resetText(now, now + 4 * 86400 + 6 * 3600 + 59 * 60)).toBe('4d6h')
  expect(resetText(now, now + 2 * 86400 + 20 * 60)).toBe('2d')
  expect(resetText(now, now - 5)).toBe('')
  expect(resetText(now, undefined)).toBe('')
})

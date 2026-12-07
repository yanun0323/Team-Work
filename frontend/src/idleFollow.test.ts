import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { MOVE_PX, watchIdle } from './idleFollow'

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

/** A watcher on a bare event target, with the map's state in plain variables. */
function setup(seconds = 60) {
  const target = new EventTarget()
  const state = { seconds, main: true, following: false, onMap: true, focused: true, starts: 0, stops: 0 }
  const stopped: string[] = []
  const watch = watchIdle(target, {
    seconds: () => state.seconds,
    canStart: () => state.main,
    following: () => state.following,
    start: () => void (state.starts++, state.following = true),
    stop: (e) => void (state.stops++, state.following = false, stopped.push(e.type)),
    onMap: () => state.onMap,
    focused: () => state.focused,
  })
  const fire = (type: string) => {
    const e = new Event(type, { cancelable: true })
    target.dispatchEvent(e)
    return e
  }
  const move = (x: number, y = 0) => void target.dispatchEvent(Object.assign(new Event('pointermove'), { clientX: x, clientY: y }))
  return { state, watch, fire, move, stopped }
}

it('starts following once the main screen is left alone for the wait', () => {
  const { state } = setup(60)
  vi.advanceTimersByTime(59_000)
  expect(state.starts).toBe(0)
  vi.advanceTimersByTime(1_000)
  expect(state.starts).toBe(1)
})

it('counts the wait again from each click, drag or wheel', () => {
  const { state, fire } = setup(10)
  for (const type of ['pointerdown', 'wheel', 'keydown']) {
    vi.advanceTimersByTime(9_000)
    fire(type)
  }
  vi.advanceTimersByTime(9_000)
  expect(state.starts).toBe(0)
  vi.advanceTimersByTime(1_000)
  expect(state.starts).toBe(1)
})

it('stops following once the mouse moves far enough, and counts the wait again from there', () => {
  const { state, move, stopped } = setup(10)
  move(100, 100)
  vi.advanceTimersByTime(10_000)
  expect(state.starts).toBe(1)
  move(103, 104)
  expect(state.stops).toBe(0)
  move(100 + MOVE_PX, 100)
  expect(state.stops).toBe(1)
  expect(stopped).toEqual(['pointermove'])
  vi.advanceTimersByTime(9_000)
  move(100 + MOVE_PX * 2, 100)
  vi.advanceTimersByTime(9_000)
  expect(state.starts).toBe(1)
  vi.advanceTimersByTime(1_000)
  expect(state.starts).toBe(2)
})

it('leaves the following be when a nudge or the page under a still pointer sends moves', () => {
  const { state, move } = setup(10)
  vi.advanceTimersByTime(10_000)
  // the first move only marks where the pointer is
  move(500, 500)
  for (let i = 0; i < 20; i++) move(500 + (i % 3), 500 - (i % 2))
  expect(state.stops).toBe(0)
})

it('ignores the mouse passing over the window while another app is in front', () => {
  const { state, move } = setup(10)
  state.focused = false
  vi.advanceTimersByTime(10_000)
  move(0)
  move(400, 300)
  expect(state.stops).toBe(0)
  vi.advanceTimersByTime(10_000)
  expect(state.starts).toBe(1)
  // back in front, where it was while away doesn't count as moving
  state.focused = true
  move(800, 600)
  expect(state.stops).toBe(0)
  move(800 + MOVE_PX, 600)
  expect(state.stops).toBe(1)
})

it('counts only time spent on the main screen, and never when off', () => {
  const { state } = setup(10)
  state.main = false
  vi.advanceTimersByTime(60_000)
  expect(state.starts).toBe(0)
  state.main = true
  vi.advanceTimersByTime(9_000)
  expect(state.starts).toBe(0)
  vi.advanceTimersByTime(1_000)
  expect(state.starts).toBe(1)

  const off = setup(0)
  vi.advanceTimersByTime(3 * 3600_000)
  expect(off.state.starts).toBe(0)
})

it('stops following on a wheel, which then does nothing else on the map', () => {
  const { state, fire } = setup(10)
  vi.advanceTimersByTime(10_000)
  expect(fire('wheel').defaultPrevented).toBe(true)
  expect(state.stops).toBe(1)
  // the wait starts again from there
  vi.advanceTimersByTime(9_000)
  expect(state.starts).toBe(1)
  vi.advanceTimersByTime(1_000)
  expect(state.starts).toBe(2)
})

it('stops following on a press and lets it through, so whatever was clicked answers at once', () => {
  const { state, fire, stopped } = setup(10)
  vi.advanceTimersByTime(10_000)
  expect(fire('pointerdown').defaultPrevented).toBe(false)
  expect(fire('click').defaultPrevented).toBe(false)
  expect(state.stops).toBe(1)
  // told what stopped it, so the press can be kept from dragging the map
  expect(stopped).toEqual(['pointerdown'])
})

it('lets a wheel off the map through while stopping, and leaves input alone when not following', () => {
  const { state, fire } = setup(10)
  vi.advanceTimersByTime(10_000)
  state.onMap = false
  expect(fire('wheel').defaultPrevented).toBe(false)
  expect(state.stops).toBe(1)
  state.onMap = true
  expect(fire('wheel').defaultPrevented).toBe(false)
  expect(state.stops).toBe(1)
})

it('stops listening once disposed', () => {
  const { state, watch, fire } = setup(10)
  watch.dispose()
  vi.advanceTimersByTime(60_000)
  expect(state.starts).toBe(0)
  state.following = true
  fire('pointerdown')
  expect(state.stops).toBe(0)
})

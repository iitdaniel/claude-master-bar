import { expect, mock, test } from 'claude-code/testing'

const BAND = {
  plugin: 'master-bar',
  component: 'AbovePrompt',
  props: {
    hasSurvey: false,
    isCollapsed: false,
    isWorking: false,
    maxRows: 10,
    bodyColumns: 100,
    scroll: { offset: 0, bodyRows: 10 },
    view: {},
  },
} as const

const BESIDE = {
  plugin: 'master-bar',
  component: 'BesidePrompt',
  props: { maxColumns: 40, floatRows: 10, floatColumns: 120, isWorking: false, view: {} },
} as const

const SURFACES = ['terminal', 'desktop'] as const

// The terminal draws the band above the prompt; Desktop floats the row from beside it.
function inside(surface: (typeof SURFACES)[number]) {
  return surface === 'desktop' ? { in: 'bar' } : {}
}

function where(surface: (typeof SURFACES)[number]) {
  return surface === 'desktop' ? { ...BESIDE, surface } : { ...BAND, surface }
}

function measure(now: number, minutesLeft: number | null) {
  return {
    context: { tokens: 84_000, window: 200_000, percent: 42 },
    rateLimits: [
      { kind: 'five_hour', percentUsed: 67.5 },
      { kind: 'seven_day', percentUsed: 91 },
    ],
    promptCache:
      minutesLeft === null
        ? { isWarm: false, ttl: '1h' as const }
        : { isWarm: true, ttl: '1h' as const, expiresAt: now + minutesLeft * 60_000 },
    changed: ['context', 'rateLimits', 'promptCache'] as ('context' | 'rateLimits' | 'promptCache')[],
  }
}

test('rings and a warm cache with minutes left, on terminal and desktop', async ($, on) => {
  const clock = mock.clock(on, { now: 1_000_000 })
  const now = clock.now()
  on('session.measure', (_, e) => ({ changed: e.changed }))
  await $.session.measure(measure(now, 37))

  for (const surface of SURFACES) {
    const ui = await $.ui.mount(where(surface))
    expect((await ui.find({ type: 'Text', text: /42% context/, ...inside(surface) }))?.text).toContain('42% context')
    expect((await ui.find({ type: 'Text', text: /68% 5h/, ...inside(surface) }))?.text).toContain('68% 5h')
    expect((await ui.find({ type: 'Text', text: /91% 7d/, ...inside(surface) }))?.text).toContain('91% 7d')
    expect((await ui.find({ type: 'Text', text: /cache/, ...inside(surface) }))?.text).toContain('warm 37m cache')
    const master =
      surface === 'desktop'
        ? await ui.find({ type: 'Text', text: /✦ Master prompt/, in: 'bar' })
        : await ui.find({ type: 'Button', key: 'master-prompt' })
    expect(master).toBeDefined()
    await ui.unmount()
  }
})

test('a cold cache reads cold', async ($, on) => {
  mock.clock(on, { now: 1_000_000 })
  on('session.measure', (_, e) => ({ changed: e.changed }))
  await $.session.measure(measure(1_000_000, null))

  for (const surface of SURFACES) {
    const ui = await $.ui.mount(where(surface))
    expect((await ui.find({ type: 'Text', text: /cache/, ...inside(surface) }))?.text).toContain('cold cache')
    await ui.unmount()
  }
})

test('Master prompt rewrites the draft into the box and does not send it', async ($, on) => {
  mock.clock(on)
  const sent: string[] = []
  const filled: { text: string; mode?: string }[] = []
  let asked = ''

  on('prompt.read', () => ({ value: { text: 'fix the login bug', cursor: 17 } }))
  on('session.model', () => ({ value: 'claude-opus-5-5' }))
  on('model.complete', (_, e) => {
    asked = e.prompt
    return {
      value: {
        isAnswered: true,
        text: 'Find and fix the login bug, add a regression test, and show it passing.',
        model: e.model,
        usage: { input_tokens: 10, output_tokens: 20, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
      },
    }
  })
  on('prompt.fill', (_, e) => {
    filled.push({ text: e.text, mode: e.mode })
    return { isFilled: true, text: e.text }
  })
  on('prompt.submit', (_, e) => {
    sent.push(e.text)
    return { text: e.text }
  })

  for (const surface of SURFACES) {
    filled.length = 0
    const ui = await $.ui.mount(where(surface))
    if (surface === 'desktop') await ui.post({ press: 'master-prompt' })
    else await ui.press({ key: 'master-prompt' })
    expect(asked).toContain('fix the login bug')
    expect(filled).toEqual([
      { text: 'Find and fix the login bug, add a regression test, and show it passing.', mode: 'replace' },
    ])
    expect(sent).toEqual([])
    await ui.unmount()
  }
})

test('Master prompt with an empty draft calls no model', async ($, on) => {
  mock.clock(on)
  let calls = 0
  on('prompt.read', () => ({ value: { text: '   ', cursor: 0 } }))
  on('model.complete', (_, e) => {
    calls += 1
    return {
      value: {
        isAnswered: false,
        reason: 'empty-reply',
        model: e.model,
        usage: { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
      },
    }
  })
  on('ui.toast', () => ({ value: undefined }))

  const ui = await $.ui.mount(where('terminal'))
  await ui.press({ key: 'master-prompt' })
  expect(calls).toBe(0)
  await ui.unmount()
})

test('the cache countdown runs down and turns cold after the hour', async ($, on) => {
  const clock = mock.clock(on, { now: 5_000_000 })
  on('session.measure', (_, e) => ({ changed: e.changed }))
  await $.session.measure(measure(clock.now(), 60))

  const ui = await $.ui.mount(where('terminal'))
  expect((await ui.find({ type: 'Text', text: /cache/ }))?.text).toContain('warm 60m cache')
  await clock.advance(45 * 60_000)
  await ui.unmount()

  const later = await $.ui.mount(where('terminal'))
  expect((await later.find({ type: 'Text', text: /cache/ }))?.text).toContain('warm 15m cache')
  await later.unmount()

  await clock.advance(16 * 60_000)
  const cold = await $.ui.mount(where('desktop'))
  expect((await cold.find({ type: 'Text', text: /cache/, in: 'bar' }))?.text).toContain('cold cache')
  await cold.unmount()
})

test('Desktop hides the band and floats the row instead', async ($, on) => {
  mock.clock(on)
  const band = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect(await band.find({ type: 'Text', text: /context/ })).toBeUndefined()
  await band.unmount()
})

test('on Desktop a click on the Master prompt words rewrites the draft', async ($, on) => {
  const clock = mock.clock(on, { now: 1_000_000 })
  on('session.measure', (_, e) => ({ changed: e.changed }))
  const filled: string[] = []
  on('prompt.read', () => ({ value: { text: 'fix the login bug', cursor: 17 } }))
  on('session.model', () => ({ value: 'claude-opus-5-5' }))
  on('model.complete', (_, e) => ({
    value: {
      isAnswered: true,
      text: 'A stronger prompt.',
      model: e.model,
      usage: { input_tokens: 1, output_tokens: 1, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
    },
  }))
  on('prompt.fill', (_, e) => {
    filled.push(e.text)
    return { isFilled: true, text: e.text }
  })

  await $.session.measure(measure(clock.now(), 37))
  const ui = await $.ui.mount(where('desktop'))
  // Meters: '◑ 42% context' 15, '◕ 68% 5h' 10, '● 91% 7d' 10, '● warm 37m cache' 18 = 53.
  await ui.pointer({ type: 'move', x: 20, y: 0 })
  await ui.pointer({ type: 'down', x: 20, y: 0, button: 'left' })
  await ui.pointer({ type: 'up', x: 20, y: 0, button: 'left' })
  expect(filled).toEqual([])
  await ui.pointer({ type: 'move', x: 56, y: 0 })
  await ui.pointer({ type: 'down', x: 56, y: 0, button: 'left' })
  await ui.pointer({ type: 'up', x: 56, y: 0, button: 'left' })
  expect(filled).toEqual(['A stronger prompt.'])
  await ui.unmount()
})

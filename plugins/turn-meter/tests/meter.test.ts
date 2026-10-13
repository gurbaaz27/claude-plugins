import type { RenderElement } from 'claude-code'
import { expect, mock, test } from 'claude-code/testing'

import { formatDuration, formatLabel, remainingMs } from '../hooks/meter'

const MODE = {
  plugin: 'turn-meter',
  surface: 'terminal',
  component: 'SessionMode',
  props: { modes: ['focus'] },
} as const

test('time left is the median of what longer past turns still had to go', () => {
  expect(remainingMs([10_000, 60_000, 80_000, 100_000], 20_000)).toBe(60_000)
  expect(remainingMs([10_000, 60_000], 0)).toBe(null)
  expect(remainingMs([10_000, 20_000, 30_000], 25_000)).toBe(null)
})

test('labels read as a footer mode', () => {
  expect(formatDuration(59_400)).toBe('59s')
  expect(formatDuration(130_000)).toBe('2m 10s')
  expect(formatDuration(3_840_000)).toBe('1h 4m')
  expect(formatLabel(null, null)).toBe('– tps · eta ?')
  expect(formatLabel(41.6, 130_000)).toBe('42 tps · ~2m 10s left')
})

test('the footer shows speed and time left while a turn runs', async ($, on) => {
  const clock = mock.clock(on, { now: 1_000_000 })
  mock.store(on, { durations: [60_000, 60_000, 60_000, 60_000] })
  on('turn.start', (_$, e) => ({ turnId: e.turnId }))
  on('turn.complete', () => ({ text: '' }))
  on('turn.step', async function* (_$, e) {
    yield { kind: 'text', index: 0, text: 'x'.repeat(400) }
    await clock.sleep(2000)
    yield {
      kind: 'stop',
      stopReason: 'end_turn',
      usage: {
        model: 'test',
        input_tokens: 1,
        output_tokens: 100,
        cache_read_input_tokens: 0,
        cache_creation_input_tokens: 0,
      },
    }

    return {
      turnId: e.turnId,
      index: e.index,
      answer: '',
      toolUses: [],
      stopReason: 'end_turn',
      usage: null,
    }
  })
  on('ui.render', { component: 'SessionMode' }, ($$, e) => {
    const { Text } = $$.ui.resolve(e)

    return h(Text, null, e.props.modes.join(' & ')) as RenderElement
  })

  const ui = await $.ui.mount(MODE)
  const shown = async () => (await ui.find({ type: 'Text' }))?.text

  expect(await shown()).toBe('focus')

  await $.turn.start({ text: 'go', turnId: 't1' })
  expect(await shown()).toBe('focus & – tps · ~1m 0s left')

  const step = (async () => {
    const stream = $.turn.step({ turnId: 't1', index: 0, model: 'test', messageCount: 1 })

    for await (const chunk of stream) {
      void chunk
    }
  })()
  await clock.advance(1000)
  // 400 characters in a second, at 4 to a token.
  expect(await shown()).toBe('focus & 100 tps · ~59s left')

  await clock.advance(1000)
  await step
  await clock.advance(1000)
  // The response's own count: 100 tokens over its 2 seconds.
  expect(await shown()).toBe('focus & 50 tps · ~57s left')

  await $.turn.complete({
    answer: '',
    reason: 'answer',
    durationMs: 3000,
    isAborted: false,
    turnId: 't1',
  })
  // The last values stay once the turn has ended.
  expect(await shown()).toBe('focus & 50 tps · ~57s left')
  await ui.unmount()
})

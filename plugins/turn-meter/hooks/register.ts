import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, Timer } from 'claude-code'

import type { TurnMeterLabel } from '../types'
import {
  HISTORY_KEY,
  HISTORY_SIZE,
  formatLabel,
  remainingMs,
  toHistory,
} from './meter'

const label = atom({ plugin: 'turn-meter', key: 'label' } as const, null)

const TICK_MS = 1000

type Turn = {
  id: string
  startedAt: number
  history: number[]
  chars: number
  sampledChars: number
  sampledAt: number
  tps: number | null
  etaMs: number | null
  isSampling: boolean
  tick?: Timer
}

type Meter = {
  turn: Turn | null
  // Streamed characters per output token: 4 until a response's usage says.
  charsPerToken: number
  shown: TurnMeterLabel
}

async function show($: EngineInterface, meter: Meter, text: TurnMeterLabel) {
  if (text === meter.shown) {
    return
  }

  meter.shown = text
  await update($, label, () => text)
}

async function sample($: EngineInterface, meter: Meter, turn: Turn) {
  if (turn !== meter.turn || turn.isSampling) {
    return
  }

  turn.isSampling = true

  try {
    const now = await $.clock.now()
    const seconds = (now - turn.sampledAt) / 1000
    const chars = turn.chars - turn.sampledChars

    if (chars > 0 && seconds > 0) {
      const rate = chars / meter.charsPerToken / seconds
      turn.tps = turn.tps === null ? rate : turn.tps * 0.6 + rate * 0.4
    }

    turn.sampledAt = now
    turn.sampledChars = turn.chars

    if (turn === meter.turn) {
      turn.etaMs = remainingMs(turn.history, now - turn.startedAt)
      await show($, meter, formatLabel(turn.tps, turn.etaMs))
    }
  } finally {
    turn.isSampling = false
  }
}

export const register: Register = on => {
  const meter: Meter = { turn: null, charsPerToken: 4, shown: null }

  on('session.start', async ($, e, next) => {
    await update($, label, () => null)

    return next(e)
  })

  on('turn.start', async ($, e, next) => {
    meter.turn?.tick?.cancel()

    const startedAt = await $.clock.now()
    const history = toHistory(await $.store.get(HISTORY_KEY))
    const turn: Turn = {
      id: e.turnId,
      startedAt,
      history,
      chars: 0,
      sampledChars: 0,
      sampledAt: startedAt,
      tps: null,
      etaMs: remainingMs(history, 0),
      isSampling: false,
    }
    turn.tick = $.clock.every(TICK_MS, () => void sample($, meter, turn))
    meter.turn = turn
    await show($, meter, formatLabel(null, turn.etaMs))

    return next(e)
  })

  on('turn.step', async function* ($, e, next) {
    const turn = meter.turn

    if (turn === null || e.agentId !== undefined || e.turnId !== turn.id) {
      return yield* next(e)
    }

    let firstAt: number | null = null
    let chars = 0

    for await (const chunk of next(e)) {
      const size =
        chunk.kind === 'text' || chunk.kind === 'thinking'
          ? chunk.text.length
          : chunk.kind === 'input'
            ? chunk.json.length
            : 0

      if (size > 0) {
        firstAt ??= await $.clock.now()
        chars += size
        turn.chars += size
      }

      if (chunk.kind === 'stop' && firstAt !== null && chunk.usage !== null) {
        const now = await $.clock.now()
        const tokens = chunk.usage.output_tokens
        const seconds = (now - firstAt) / 1000

        if (tokens > 0 && seconds >= 0.25) {
          turn.tps = tokens / seconds
          meter.charsPerToken = Math.min(8, Math.max(0.5, chars / tokens))
        }

        turn.sampledAt = now
        turn.sampledChars = turn.chars
      }

      yield chunk
    }
  })

  on('turn.complete', async ($, e, next) => {
    const turn = meter.turn

    if (turn !== null && e.agentId === undefined && e.turnId === turn.id) {
      turn.tick?.cancel()
      meter.turn = null

      if (e.reason === 'answer') {
        const durations = [...turn.history, e.durationMs].slice(-HISTORY_SIZE)
        await $.store.set(HISTORY_KEY, durations)
      }

      // The last values stay in the footer until the next turn starts.
      await show($, meter, formatLabel(turn.tps, turn.etaMs))
    }

    return next(e)
  })

  on('ui.render', { component: 'SessionMode' }, async ($, e, next) => {
    const text = await read($, label)

    return text === null
      ? next(e)
      : next({ ...e, props: { ...e.props, modes: [...e.props.modes, text] } })
  })
}

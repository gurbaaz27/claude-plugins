export const HISTORY_KEY = 'durations'
export const HISTORY_SIZE = 200

const MIN_SAMPLES = 3

const median = (sorted: readonly number[]): number => {
  const middle = Math.floor(sorted.length / 2)
  const upper = sorted[middle] ?? 0

  return sorted.length % 2 === 1 ? upper : ((sorted[middle - 1] ?? upper) + upper) / 2
}

// Of the past turns that ran at least this long, the median time they still
// had to go; null while too few of them did to say.
export const remainingMs = (
  history: readonly number[],
  elapsedMs: number,
): number | null => {
  const longer = history.filter(ms => ms > elapsedMs).sort((a, b) => a - b)

  return longer.length < MIN_SAMPLES ? null : median(longer) - elapsedMs
}

export const formatDuration = (ms: number): string => {
  const seconds = Math.max(0, Math.round(ms / 1000))

  if (seconds < 60) {
    return `${seconds}s`
  }

  const minutes = Math.floor(seconds / 60)

  return minutes < 60
    ? `${minutes}m ${seconds % 60}s`
    : `${Math.floor(minutes / 60)}h ${minutes % 60}m`
}

const formatSpeed = (tps: number | null): string =>
  tps === null ? '– tps' : `${Math.round(tps)} tps`

export const formatLabel = (tps: number | null, etaMs: number | null): string => {
  const eta = etaMs === null ? 'eta ?' : `~${formatDuration(etaMs)} left`

  return `${formatSpeed(tps)} · ${eta}`
}

export const toHistory = (stored: unknown): number[] =>
  Array.isArray(stored)
    ? stored.filter((ms): ms is number => typeof ms === 'number')
    : []

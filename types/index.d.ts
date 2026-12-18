export type Meter = {
  /** Context window fill, 0-100; null before the first response. */
  context: number | null
  /** 5-hour usage window, 0-100; null off a subscription or before a reading. */
  fiveHour: number | null
  /** 7-day usage window, 0-100; null off a subscription or before a reading. */
  sevenDay: number | null
  /** When the prompt cache expires, in $.clock.now() ms; null when nothing is cached. */
  cacheExpiresAt: number | null
}

declare module 'claude-code' {
  interface PluginState {
    'master-bar': { meter: Meter; now: number; isRewriting: boolean }
  }
}

import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, SessionMeasureInput, SessionUsage } from 'claude-code'

import type { Meter } from '../types'
import type { FloatItem, FloatProps } from './float'

const EMPTY: Meter = { context: null, fiveHour: null, sevenDay: null, cacheExpiresAt: null }

const meter = atom({ plugin: 'master-bar', key: 'meter' } as const, EMPTY)
const now = atom({ plugin: 'master-bar', key: 'now' } as const, 0)
const isRewriting = atom({ plugin: 'master-bar', key: 'isRewriting' } as const, false)

const REWRITE_SYSTEM = `You turn a rough draft prompt for Claude Code (an AI coding agent working in the user's project) into a stronger, more ambitious prompt.

Rules:
- Keep the user's intent and every concrete detail they gave: file names, commands, versions, constraints, names, numbers.
- State the goal plainly up front, then what "done" looks like as checkable success criteria.
- Raise the ambition: ask for the complete, polished, well-tested result rather than the minimum, and for edge cases, error handling and verification (run it, test it, show it working).
- Add useful structure (context, task, constraints, deliverables) only where it helps; no filler, no hype.
- Do not invent facts about the project. Where something important is unknown, tell Claude to look it up in the project or ask, instead of guessing.
- Write it as the prompt itself, in the user's voice, addressed to Claude. Match the draft's language.
- Reply with the rewritten prompt only: no preamble, no explanation, no surrounding quotes or code fences.`

type Usage = Pick<SessionUsage, 'context' | 'rateLimits' | 'promptCache'> | SessionMeasureInput

function toMeter(u: Usage): Meter {
  const limit = (kind: string) => u.rateLimits.find(r => r.kind === kind)?.percentUsed ?? null
  const cache = u.promptCache
  return {
    context: u.context.percent ?? null,
    fiveHour: limit('five_hour'),
    sevenDay: limit('seven_day'),
    cacheExpiresAt: cache?.isWarm && cache.expiresAt !== undefined ? cache.expiresAt : null,
  }
}

async function refresh($: EngineInterface, u?: Usage) {
  const usage = u ?? (await $.session.usage())
  const t = await $.clock.now()
  await update($, meter, () => toMeter(usage))
  await update($, now, () => t)
}

function level(pct: number): 'ok' | 'warning' | 'error' {
  return pct >= 85 ? 'error' : pct >= 60 ? 'warning' : 'ok'
}

// Ring colors: a calm blue while there is room, amber, then red.
const HEX = { ok: '#8fb3ff', warning: '#e3a73b', error: '#f0605a' } as const
const TERM = { ok: 'suggestion', warning: 'warning', error: 'error' } as const
const CACHE_HEX = '#e07a4c'
const GRADIENT = ['#f0883e', '#e8635a', '#db61a2', '#b96ad9', '#8a7cf0', '#5f9cf5', '#3fb7c9']
const HOUR = 60 * 60_000

function glyph(fraction: number): string {
  if (fraction < 0.125) return '○'
  if (fraction < 0.375) return '◔'
  if (fraction < 0.625) return '◑'
  if (fraction < 0.875) return '◕'
  return '●'
}

function ringSvg(fraction: number, color: string): string {
  const r = 6.5
  const c = 2 * Math.PI * r
  const filled = Math.max(0, Math.min(1, fraction)) * c
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 18 18">` +
    `<circle cx="9" cy="9" r="${r}" fill="none" stroke="#8b8b8b" stroke-opacity="0.35" stroke-width="2.5"/>` +
    (filled > 0
      ? `<circle cx="9" cy="9" r="${r}" fill="none" stroke="${color}" stroke-width="2.5" ` +
        `stroke-linecap="round" stroke-dasharray="${filled.toFixed(2)} ${c.toFixed(2)}" transform="rotate(-90 9 9)"/>`
      : '') +
    `</svg>`
  )
}

function gradientColor(i: number, n: number): string {
  const at = n <= 1 ? 0 : (i / (n - 1)) * (GRADIENT.length - 1)
  return GRADIENT[Math.round(at)] ?? '#f0883e'
}

type Cache = { isWarm: boolean; value: string; fraction: number }

type Item = { key: string; alt: string; value: string; label: string; fraction: number; hex: string; term: string; isEmpty: boolean }

function buildItems(m: Meter, cache: Cache): Item[] {
  const usage = (key: string, label: string, alt: string, pct: number | null): Item => ({
    key,
    alt,
    label,
    value: pct === null ? '–' : `${Math.round(pct)}%`,
    fraction: (pct ?? 0) / 100,
    hex: HEX[level(pct ?? 0)],
    term: pct === null ? 'inactive' : TERM[level(pct)],
    isEmpty: pct === null,
  })
  return [
    usage('ctx', 'context', 'Context window', m.context),
    usage('5h', '5h', '5-hour limit', m.fiveHour),
    usage('7d', '7d', '7-day limit', m.sevenDay),
    {
      key: 'cache',
      alt: 'Prompt cache',
      label: 'cache',
      value: cache.value,
      fraction: cache.fraction,
      hex: CACHE_HEX,
      term: cache.isWarm ? 'claude' : 'inactive',
      isEmpty: !cache.isWarm,
    },
  ]
}

async function snapshot($: EngineInterface) {
  const m = await read($, meter)
  const t = Math.max(await read($, now), await $.clock.now())
  const busy = await read($, isRewriting)
  const cache = cacheState(m, t)
  return { items: buildItems(m, cache), title: busy ? 'Rewriting…' : 'Master prompt' }
}

function cacheState(m: Meter, t: number): Cache {
  if (m.cacheExpiresAt === null || m.cacheExpiresAt <= t) {
    return { isWarm: false, value: 'cold', fraction: 0 }
  }
  const left = m.cacheExpiresAt - t
  const minutes = Math.max(1, Math.ceil(left / 60_000))
  return { isWarm: true, value: `warm ${minutes}m`, fraction: Math.min(1, left / HOUR) }
}

async function masterPrompt($: EngineInterface) {
  if (await read($, isRewriting)) return
  const { text: draft } = await $.prompt.read()
  if (draft.trim() === '') {
    $.ui.toast('Type a draft in the prompt box first, then press Master prompt.')
    return
  }

  await update($, isRewriting, () => true)
  try {
    const ask = {
      system: REWRITE_SYSTEM,
      prompt: `Rewrite this draft prompt:\n\n<draft>\n${draft}\n</draft>`,
      maxTokens: 4000,
      timeoutMs: 120_000,
    }
    let model = await $.session.model()
    let r
    try {
      r = await $.model.complete({ ...ask, model })
    } catch {
      model = 'sonnet'
      r = await $.model.complete({ ...ask, model })
    }

    if (!r.isAnswered || r.text.trim() === '') {
      $.ui.toast(`Master prompt failed (${r.isAnswered ? 'empty reply' : r.reason}). Your draft is unchanged.`)
      return
    }

    const { text: current } = await $.prompt.read()
    if (current !== draft) {
      $.ui.toast('The draft changed while it was being rewritten, so it was left as you have it.')
      return
    }

    const filled = await $.prompt.fill({ text: r.text.trim(), mode: 'replace' })
    if (!filled.isFilled) {
      $.ui.toast('Could not put the rewritten prompt in the box. Your draft is unchanged.')
    }
  } finally {
    await update($, isRewriting, () => false)
  }
}

async function compact($: EngineInterface) {
  $.ui.toast('Compacting the conversation…')
  try {
    await $.session.compact()
  } catch {
    $.ui.toast('Could not compact right now.')
  }
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const result = await next(e)
    await refresh($).catch(() => undefined)
    // Keeps the cache countdown current; reads only the engine's own figures.
    $.clock.every(20_000, () => {
      void refresh($).catch(() => undefined)
    })
    return result
  })

  on('session.measure', async ($, e, next) => {
    await refresh($, e)
    return next(e)
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey) return next(e)

    // Desktop's Code tab draws the floating row from BesidePrompt instead.
    if (e.surface === 'desktop') return next(e)

    const { items, title } = await snapshot($)
    const isTerminal = e.surface === 'terminal'
    const ui = $.ui.resolve(e)
    const { Box, Text, Button } = ui

    const meterView = (it: Item) => {
      if (isTerminal || !('Svg' in ui)) {
        return (
          <Text key={it.key}>
            <Text color={it.term}>{it.isEmpty ? '○' : glyph(it.fraction)}</Text>{' '}
            <Text bold>{it.value}</Text> <Text dimColor>{it.label}</Text>
          </Text>
        )
      }
      const { Svg } = ui
      return (
        <Box key={it.key} flexDirection="row" gap="xs" alignItems="center">
          <Svg source={ringSvg(it.fraction, it.hex)} alt={`${it.alt}: ${it.value}`} width={18} height={18} />
          <Text>
            <Text weight="semibold" tabular>
              {it.value}
            </Text>{' '}
            <Text dimColor>{it.label}</Text>
          </Text>
        </Box>
      )
    }

    return (
      <Box flexDirection="row" gap="md" alignItems="center" justifyContent="space-between">
        <Box flexDirection="row" gap="lg" alignItems="center">
          {items.map(meterView)}
        </Box>
        <Box flexDirection="row" gap="sm" alignItems="center">
          <Button key="master-prompt" label={title} hotkey="m" onPress={() => masterPrompt($)}>
            <Text color={CACHE_HEX}>✦ </Text>
            {[...title].map((ch, i) => (
              <Text color={gradientColor(i, title.length)} bold>
                {ch}
              </Text>
            ))}
          </Button>
          <Button key="compact" label="Compact" plain hotkey="c" onPress={() => compact($)} />
        </Box>
      </Box>
    )
  })

  // Desktop: a cell of no width beside the prompt, holding a row that floats up
  // onto the prompt box's top edge with no background of its own.
  on('ui.render', { component: 'BesidePrompt' }, async ($, e, next) => {
    if (e.surface !== 'desktop') return next(e)

    const { items, title } = await snapshot($)
    const { Box } = $.ui.resolve(e)
    const { Client } = $.ui.resolve(e)
    const floatProps: FloatProps = {
      title,
      accent: CACHE_HEX,
      colors: [...title].map((_, i) => gradientColor(i, title.length)),
      items: items.map(
        (it): FloatItem => ({
          key: it.key,
          glyph: it.isEmpty ? '○' : glyph(it.fraction),
          color: it.isEmpty ? '#8b8b8b' : it.hex,
          value: it.value,
          label: it.label,
        }),
      ),
    }

    return (
      <Box width={0}>
        <Box position="absolute" anchor="above" right={0}>
          <Client key="bar" module="./float.tsx" props={floatProps} />
        </Box>
      </Box>
    )
  })

  on('ui.message', async ($, e, next) => {
    const press = (e.data as { press?: string } | null)?.press
    if (press === 'master-prompt') void masterPrompt($)
    if (press === 'compact') void compact($)
    return next(e)
  })
}

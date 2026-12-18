import type { ClientModule } from 'claude-code'

/** What the floating row draws: plain data handed over by the hooks module. */
export type FloatItem = { key: string; glyph: string; color: string; value: string; label: string }
export type FloatProps = { items: FloatItem[]; title: string; colors: string[]; accent: string }

type Hover = { hover: 'master-prompt' | 'compact' | null }

const GAP = 2

// Drawn on Desktop over the chat, standing on the prompt box's top edge. No Box
// here has a background, so the chat shows through. A floating cell draws only
// Box and Text, so the two buttons are segments of fixed width that a click on
// is a press, posted to the hooks module.
const Float: ClientModule<FloatProps, Hover> = (props, surface) => {
  const { Box, Text } = surface.elements
  const { items, title, colors, accent } = props
  const hover = surface.state?.hover ?? null

  const meters = items.map(it => ({
    key: it.key,
    width: `${it.glyph} ${it.value} ${it.label}`.length + GAP,
    node: (
      <Text>
        <Text color={it.color}>{it.glyph}</Text> <Text bold>{it.value}</Text> <Text dimColor>{it.label}</Text>
      </Text>
    ),
  }))
  const masterWidth = `✦ ${title}`.length + GAP
  const compactWidth = 'Compact'.length + GAP
  const metersWidth = meters.reduce((n, m) => n + m.width, 0)
  const masterAt = metersWidth
  const compactAt = masterAt + masterWidth

  const hit = (x: number): Hover['hover'] =>
    x >= masterAt && x < compactAt - GAP + 1
      ? 'master-prompt'
      : x >= compactAt && x < compactAt + compactWidth
        ? 'compact'
        : null

  surface.onPointer(e => {
    const target = e.type === 'leave' ? null : hit(e.x)
    if (e.type === 'up' && e.button === 'left' && target) {
      surface.post({ press: target })
    }
    if (target !== hover) surface.setState({ hover: target })
  })

  return (
    <Box flexDirection="row" alignItems="center">
      {meters.map(m => (
        <Box key={m.key} width={m.width}>
          {m.node}
        </Box>
      ))}
      <Box key="master-prompt" width={masterWidth}>
        <Text underline={hover === 'master-prompt'}>
          <Text color={accent}>✦ </Text>
          {[...title].map((ch, i) => (
            <Text color={colors[i] ?? accent} bold>
              {ch}
            </Text>
          ))}
        </Text>
      </Box>
      <Box key="compact" width={compactWidth}>
        <Text dimColor={hover !== 'compact'} underline={hover === 'compact'}>
          Compact
        </Text>
      </Box>
    </Box>
  )
}

export default Float

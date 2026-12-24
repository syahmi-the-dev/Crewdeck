// The user's own colours (Settings → Colours). The defaults are plain CSS (main.css); here a choice becomes a small style
// sheet laid over them, so "nothing chosen" is exactly the default look. What must stay readable (text on a chosen
// colour, the shades around the background) follows from the choice in CSS itself.

/** The looks a robot can have (main.css `.st-<key>`). "Rate limited" looks like Failed until it gets its own colour; a stopped subagent looks like Ended. */
export const COLOR_STATUSES = ['needs_approval', 'your_turn', 'thinking', 'running_tool', 'waiting_subagent', 'pausing', 'failed', 'rate_limited', 'unresponsive', 'completed', 'idle', 'ended'] as const
export type ColorStatus = typeof COLOR_STATUSES[number]
export interface StatusColors { fill?: string, ring?: string }
export interface Colors {
  /** One background per theme: a dark one is no use in the light theme. */
  bgDark?: string
  bgLight?: string
  accent?: string
  /** Main buttons; follows the accent when not chosen. */
  button?: string
  status: Partial<Record<ColorStatus, StatusColors>>
}

const hex = (v: unknown) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : undefined)
const defined = <T extends object>(o: T): T => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T

/** Only known names and #rrggbb values: the result ends up in a style sheet. */
export function cleanColors(raw: any): Colors {
  const status: Colors['status'] = {}
  for (const k of COLOR_STATUSES) {
    const s = defined({ fill: hex(raw?.status?.[k]?.fill), ring: hex(raw?.status?.[k]?.ring) })
    if (Object.keys(s).length) status[k] = s
  }
  return { ...defined({ bgDark: hex(raw?.bgDark), bgLight: hex(raw?.bgLight), accent: hex(raw?.accent), button: hex(raw?.button) }), status }
}

export const anyColor = (c: Colors) => Object.keys(c).length > 1 || Object.keys(c.status).length > 0

const rule = (selector: string, vars: Record<string, string>) => `${selector}{${Object.entries(vars).map(([k, v]) => `--${k}:${v}`).join(';')}}`
const DARK = 'html.dark:root'
const LIGHT = 'html:root:not(.dark)'
/** `color` with its lightness (0 to 1) changed; `chroma` = how strong the colour stays. */
const shade = (color: string, l: string, chroma = 'c') => `oklch(from ${color} ${l} ${chroma} h)`
const step = (by: number, chroma?: string) => shade('var(--ui-bg)', `calc(l + ${by})`, chroma)
/** Black on a bright colour, white on a dark one. */
export const inkOn = (color: string) => `oklch(from ${color} calc((0.7 - l) * 1000) 0 0)`

export function colorsCss(c: Colors): string {
  const out: string[] = []
  if (c.bgDark) {
    out.push(rule(DARK, {
      'ui-bg': shade(c.bgDark, 'min(l, 0.27)'), 'ui-bg-muted': step(0.04), 'ui-bg-elevated': step(0.075), 'ui-bg-accented': step(0.14),
      'ui-border': step(0.12), 'ui-border-muted': step(0.085), 'ui-border-accented': step(0.2),
      'obs-surface': step(0.03), 'obs-surface-2': step(0.055), 'obs-border': step(0.12), 'obs-selected': step(0.07)
    }))
  }
  if (c.bgLight) {
    out.push(rule(LIGHT, {
      'ui-bg': shade(c.bgLight, 'max(l, 0.93)', 'min(c, 0.06)'), 'ui-bg-muted': step(0.01), 'ui-bg-elevated': step(-0.015), 'ui-bg-accented': step(-0.06),
      'ui-border': step(-0.05), 'ui-border-muted': step(-0.03), 'ui-border-accented': step(-0.13), 'ui-text-dimmed': '#5c6258',
      'obs-surface': step(0.04, 'calc(c * 0.35)'), 'obs-surface-2': step(0.02, 'calc(c * 0.5)'), 'obs-border': step(-0.05), 'obs-selected': step(-0.02)
    }))
  }
  if (c.accent) {
    const a = c.accent
    out.push(rule(DARK, { 'ui-primary': a, 'obs-accent': a, 'obs-accent-mid': a, 'obs-accent-ink': shade(a, 'max(l, 0.85)'), 'obs-accent-soft': `color-mix(in oklab, ${a} 12%, transparent)` }))
    out.push(rule(LIGHT, { 'ui-primary': a, 'obs-accent': a, 'obs-accent-mid': shade(a, 'min(l, 0.62)'), 'obs-accent-ink': shade(a, 'min(l, 0.45)'), 'obs-accent-soft': `color-mix(in oklab, ${a} 18%, var(--obs-surface))` }))
  }
  if (c.button) out.push(rule('html:root:root', { 'obs-btn': c.button }))

  for (const key of COLOR_STATUSES) {
    const s = c.status[key] ?? (key === 'rate_limited' ? c.status.failed : undefined)
    if (!s) continue
    const vars = (ink: string, ring: string) => ({
      ...(s.fill ? { 'st-fill': s.fill, 'st-dot': s.fill, 'st-pill': s.fill, 'st-on': inkOn(s.fill), 'st-ink': shade(s.fill, ink), 'st-ring': shade(s.fill, ring) } : {}),
      ...(s.ring ? { 'st-ring': s.ring } : {})
    })
    out.push(rule(`html:not(.dark) .st-${key}.st-${key}`, vars('min(l, 0.47)', 'min(l, 0.6)')))
    out.push(rule(`html.dark .st-${key}.st-${key}`, vars('max(l, 0.78)', 'max(l, 0.8)')))
  }
  return out.join('\n')
}

// A project's name badge: a solid fill in the project's colour ('#rrggbb'), with black or white text, whichever
// contrasts more (WCAG relative luminance). No colour: the neutral badge.
function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
}

/** Text colour for a fill: black when it contrasts more than white. */
export function textOn(hex: string) {
  const l = luminance(hex)
  return (l + 0.05) / 0.05 > 1.05 / (l + 0.05) ? '#000000' : '#ffffff'
}

/** Attributes for the badge element: `v-bind="projectBadge(s.projectColor)"`. */
export function projectBadge(hex: string | null | undefined) {
  if (!hex) return { class: 'obs-border bg-elevated text-highlighted' }
  return { style: { backgroundColor: hex, borderColor: hex, color: textOn(hex) } }
}

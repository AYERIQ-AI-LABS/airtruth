// WCAG 2.x contrast, so tests can prove the 4.5:1 rule on band colours and banners
// (Q5, Task 14 D3, D21).

/** [r, g, b, a] in 0–255 (a in 0–1) from #rrggbb or #rrggbbaa. */
function parse(hex: string): [number, number, number, number] {
  const m = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(hex);
  if (!m?.[1]) throw new Error(`not a #rrggbb colour: ${hex}`);
  const n = parseInt(m[1], 16);
  const a = m[2] === undefined ? 1 : parseInt(m[2], 16) / 255;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255, a];
}

function luminance(hex: string): number {
  const [r, g, b] = parse(hex).map((c) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG 2.x contrast ratio of two opaque colours, 1 to 21, in either order. */
export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** `top` (#rrggbbaa or #rrggbb) laid over the opaque `bottom`, as #rrggbb. */
export function composite(top: string, bottom: string): string {
  const [tr, tg, tb, a] = parse(top);
  const [br, bg, bb] = parse(bottom);
  const mix = (t: number, b: number) => Math.floor(t * a + b * (1 - a));
  return `#${[mix(tr, br), mix(tg, bg), mix(tb, bb)].map((c) => c.toString(16).padStart(2, '0')).join('')}`;
}

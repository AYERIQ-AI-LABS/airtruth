// The app has no Node types; these are the three Node calls this test makes.
declare const __dirname: string;
const { readFileSync } = jest.requireActual<{ readFileSync(path: string): Uint8Array }>('node:fs');
const { inflateSync } = jest.requireActual<{ inflateSync(data: Uint8Array): Uint8Array }>(
  'node:zlib',
);

// F1 (device): a sensor square drew small and dark. The SDF image ramped 8 alpha
// levels per pixel, but MapLibre reads an SDF icon as its glyphs: the edge at 192 and
// one pixel per 1/8 of the 0.75 buffer (SDF_PX = 8), about 32 levels. At 8 levels the
// 1.5 px halo spread over the whole 48 px image, a dark square around a smaller fill.

/** Width, height and the RGBA rows of an 8-bit RGBA, non-interlaced PNG with filter 0. */
function decode(png: Uint8Array): { size: number; alpha(x: number, y: number): number } {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  const size = view.getUint32(16);
  const chunks: number[] = [];
  for (let at = 8; at < png.length;) {
    const length = view.getUint32(at);
    const type = String.fromCharCode(...png.subarray(at + 4, at + 8));
    if (type === 'IDAT') chunks.push(...png.subarray(at + 8, at + 8 + length));
    at += 12 + length;
  }
  const raw = inflateSync(Uint8Array.from(chunks));
  const stride = 1 + size * 4;
  return { size, alpha: (x, y) => raw[y * stride + 1 + x * 4 + 3]! };
}

const image = (name: string) => decode(readFileSync(`${__dirname}/../assets/map/${name}`));
const { size, alpha } = image('square-sdf.png');
const mid = size / 2;

test('a 48 px image whose square is solid inside', () => {
  expect(size).toBe(48);
  expect(alpha(mid, mid)).toBe(255);
});

test('the edge sits at 192 and the field falls about 32 levels per pixel', () => {
  // The square spans 8..40: pixel 39 is just inside, 40 just outside.
  expect(alpha(39, mid)).toBeGreaterThan(192);
  expect(alpha(40, mid)).toBeLessThan(192);
  expect(alpha(39, mid) - alpha(40, mid)).toBeGreaterThanOrEqual(28);
  expect(alpha(39, mid) - alpha(40, mid)).toBeLessThanOrEqual(36);
});

test('the field reaches 0 well inside the padding, so a halo stays a thin ring', () => {
  expect(alpha(47, mid)).toBe(0);
  expect(alpha(0, 0)).toBe(0);
  expect(alpha(46, mid)).toBe(0);
});

// Round 2, A: reference stations draw as an SDF circle in the same symbol layer, so
// the circle uses the same encoding and the same 32 px across as the square.
describe('the circle', () => {
  const circle = image('circle-sdf.png');

  test('48 px, solid at the centre, edge at 192 with about 32 levels per pixel', () => {
    expect(circle.size).toBe(48);
    expect(circle.alpha(24, 24)).toBe(255);
    expect(circle.alpha(39, 24)).toBeGreaterThan(192);
    expect(circle.alpha(40, 24)).toBeLessThan(192);
    expect(circle.alpha(39, 24) - circle.alpha(40, 24)).toBeGreaterThanOrEqual(28);
  });

  test("round, not square: the square's corner is outside it, and the field is 0 at the border", () => {
    expect(alpha(37, 37)).toBeGreaterThan(192);
    expect(circle.alpha(37, 37)).toBeLessThan(192);
    expect(circle.alpha(47, 24)).toBe(0);
    expect(circle.alpha(0, 0)).toBe(0);
  });
});

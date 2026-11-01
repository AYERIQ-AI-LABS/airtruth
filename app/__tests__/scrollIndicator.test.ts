// The app has no Node types; these are the two Node calls this test makes.
declare const __dirname: string;
const { readdirSync, readFileSync } = jest.requireActual<{
  readdirSync(path: string, options: { recursive: true }): string[];
  readFileSync(path: string, encoding: 'utf8'): string;
}>('node:fs');

// Owner, 1 November: Android's scroll bar drew over the cards' right edge while a
// page scrolled, so no page or sheet shows it. The licences list keeps it: 557
// entries, where the bar shows how far down you are.
const KEEPS_INDICATOR = ['app/licenses.tsx'];

// A JSX tag, not a type argument such as useAnimatedRef<Animated.ScrollView>().
const SCROLLERS = /(?<![\w.])<(Animated\.ScrollView|ScrollView|FlatList|SectionList)\b/g;

/** The opening tag from `start` to its closing `>`, skipping `>` inside `{...}`. */
function openingTag(source: string, start: number): string {
  let depth = 0;
  for (let i = start; i < source.length; i++) {
    const c = source[i];
    if (c === '{') depth++;
    else if (c === '}') depth--;
    else if (c === '>' && depth === 0) return source.slice(start, i + 1);
  }
  throw new Error('unclosed tag');
}

const root = `${__dirname}/..`;
const files = ['app', 'src'].flatMap((dir) =>
  readdirSync(`${root}/${dir}`, { recursive: true })
    .filter((f) => f.endsWith('.tsx'))
    .map((f) => `${dir}/${f.replaceAll('\\', '/')}`),
);
const tags = files.flatMap((file) => {
  const source = readFileSync(`${root}/${file}`, 'utf8');
  return [...source.matchAll(SCROLLERS)].map((m) => ({ file, tag: openingTag(source, m.index) }));
});

test('the scan finds the scrolling screens and sheets', () => {
  expect(tags.length).toBeGreaterThanOrEqual(12);
});

test.each(tags.filter((t) => !KEEPS_INDICATOR.includes(t.file)))(
  '$file hides the vertical scroll indicator',
  ({ tag }) => {
    expect(tag).toContain('showsVerticalScrollIndicator={false}');
  },
);

test('the licences list keeps its scroll indicator', () => {
  const kept = tags.filter((t) => KEEPS_INDICATOR.includes(t.file));
  expect(kept).toHaveLength(1);
  expect(kept[0]!.tag).not.toContain('showsVerticalScrollIndicator');
});

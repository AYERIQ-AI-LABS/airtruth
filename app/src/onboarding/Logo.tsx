import { BANDS } from '@airtruth/aqi';
import Svg, { ClipPath, Defs, G, LinearGradient, Path, Rect, Stop } from 'react-native-svg';

const SIZE = 96;
// The app icon's mark (Task 22 step 1; docs/store/icon/icon.svg): a white A
// crossed by a bar in the six AQI band colours, on the blue-to-green gradient.
// Drawn in the icon's 1024 box, so the numbers match the exported assets.
const FROM = '#1e90ff';
const TO = '#00b050';
const INK = '#ffffff';
const A_PATH = 'M282 810 L512 214 L742 810';
const STROKE = 132;
const BAR = { x0: 196, x1: 828, y: 600, h: 120, outline: 18 };
const SEGMENT = (BAR.x1 - BAR.x0) / BANDS.length;

/** Decorative: the welcome step's title names the app, so a screen reader skips this. */
export function Logo() {
  const top = BAR.y - BAR.h / 2;
  return (
    <Svg width={SIZE} height={SIZE} viewBox="0 0 1024 1024" accessible={false}>
      <Defs>
        <LinearGradient id="logo" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor={FROM} />
          <Stop offset="1" stopColor={TO} />
        </LinearGradient>
        <ClipPath id="logoBar">
          <Rect x={BAR.x0} y={top} width={BAR.x1 - BAR.x0} height={BAR.h} rx={BAR.h / 2} />
        </ClipPath>
      </Defs>
      <Rect width={1024} height={1024} rx={300} fill="url(#logo)" />
      <G transform="translate(512 512) scale(0.86) translate(-512 -512)">
        <Path
          d={A_PATH}
          fill="none"
          stroke={INK}
          strokeWidth={STROKE}
          strokeLinejoin="round"
          strokeLinecap="round"
        />
        <Rect
          x={BAR.x0 - BAR.outline}
          y={top - BAR.outline}
          width={BAR.x1 - BAR.x0 + 2 * BAR.outline}
          height={BAR.h + 2 * BAR.outline}
          rx={BAR.h / 2 + BAR.outline}
          fill={INK}
        />
        <G clipPath="url(#logoBar)">
          {BANDS.map((b, i) => (
            <Rect
              key={b.band}
              testID={`logo-band-${b.band}`}
              x={BAR.x0 + i * SEGMENT - 0.5}
              y={top}
              width={SEGMENT + 1}
              height={BAR.h}
              fill={b.color}
            />
          ))}
        </G>
      </G>
    </Svg>
  );
}

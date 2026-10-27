import { StyleSheet, Text, View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

const SIZE = 96;
// The mockup's mark, until Task 22 draws the app icon: a white "A" on the
// blue-to-green gradient.
const FROM = '#1e90ff';
const TO = '#00b050';
const INK = '#ffffff';

export function Logo() {
  return (
    <View style={styles.box}>
      <Svg width={SIZE} height={SIZE} style={StyleSheet.absoluteFill}>
        <Defs>
          <LinearGradient id="logo" x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor={FROM} />
            <Stop offset="1" stopColor={TO} />
          </LinearGradient>
        </Defs>
        <Rect width={SIZE} height={SIZE} rx={28} fill="url(#logo)" />
      </Svg>
      <Text style={styles.letter} allowFontScaling={false}>
        A
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { width: SIZE, height: SIZE, alignItems: 'center', justifyContent: 'center' },
  letter: { color: INK, fontSize: 36, fontWeight: '900', letterSpacing: -1 },
});

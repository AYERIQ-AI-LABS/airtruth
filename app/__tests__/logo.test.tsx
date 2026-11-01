import { BANDS } from '@airtruth/aqi';
import { render, screen } from '@testing-library/react-native';
import { processColor } from 'react-native';

import { Logo } from '../src/onboarding/Logo';

// Task 22 step 1: the welcome step shows the app icon's mark, a white A crossed by a
// bar in the six AQI band colours. The colours come from @airtruth/aqi, so the logo
// cannot drift from the bands the app shows.
test('the logo crosses the A with a bar in the six band colours, in band order', async () => {
  await render(<Logo />);
  const segments = screen.getAllByTestId(/^logo-band-/);
  expect(segments.map((s) => s.props.testID)).toEqual(BANDS.map((b) => `logo-band-${b.band}`));
  segments.forEach((s, i) => {
    expect(s.props.fill).toMatchObject({ payload: processColor(BANDS[i]!.color) });
  });
});

test('the logo is decorative: no text for a screen reader', async () => {
  await render(<Logo />);
  expect(screen.queryByText(/./)).toBeNull();
});

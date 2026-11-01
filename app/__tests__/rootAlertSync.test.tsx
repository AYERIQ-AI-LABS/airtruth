import { renderRouter } from 'expo-router/testing-library';

import { useAlertSync } from '../src/alerts/useAlertSync';
import { useSettings } from '../src/store/settings';

// Task 19, Task 5: the root layout keeps the alert registration in step, once,
// for the whole app (plan R9).
jest.mock('../src/alerts/useAlertSync', () => ({ useAlertSync: jest.fn() }));
jest.setTimeout(20_000);

test('the root layout runs the alert sync', async () => {
  useSettings.setState({ onboarded: true });
  await renderRouter('./app', { initialUrl: '/' });
  expect(useAlertSync).toHaveBeenCalled();
});

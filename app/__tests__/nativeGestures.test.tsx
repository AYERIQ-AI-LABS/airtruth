import { render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import Swipeable from 'react-native-gesture-handler/ReanimatedSwipeable';
import Sortable from 'react-native-sortables';

// Task 15: swipe-to-delete and drag reorder are native (gesture handler, Reanimated
// 4 and its worklets). jest.setup.js loads gesture handler's jestSetup and
// Reanimated's setUpTests, so the Places list renders under Jest.
test('gesture handler, Reanimated and react-native-sortables render under Jest', async () => {
  await render(
    <GestureHandlerRootView>
      <Swipeable renderRightActions={() => <Text>delete</Text>}>
        <Text>row</Text>
      </Swipeable>
      <Sortable.Grid
        columns={1}
        data={['a', 'b']}
        keyExtractor={(k) => k}
        renderItem={({ item }) => <Text>{`item ${item}`}</Text>}
      />
    </GestureHandlerRootView>,
  );
  expect(screen.getByText('row')).toBeTruthy();
  expect(screen.getByText('item a')).toBeTruthy();
  expect(screen.getByText('item b')).toBeTruthy();
});

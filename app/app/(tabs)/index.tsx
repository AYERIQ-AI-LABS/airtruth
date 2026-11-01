import { useCallback, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet } from 'react-native';

import { useAllStations } from '../../src/api/queries';
import { Screen } from '../../src/components/Screen';
import { useLocation } from '../../src/hooks/useLocation';
import { useNowReading } from '../../src/hooks/useNowReading';
import { NowContent } from '../../src/now/NowContent';
import { useTheme } from '../../src/theme/useTheme';

/**
 * The Now tab: every NowState (Task 13) as in the approved mockups (Task 14). Pull to
 * refresh refetches the feeds and takes a new fix, never prompting (D26).
 */
export default function NowScreen() {
  const state = useNowReading();
  const { refresh } = useLocation();
  const { refetch } = useAllStations();
  const { colors } = useTheme();
  const [refreshing, setRefreshing] = useState(false);
  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await Promise.allSettled([refetch(), refresh()]);
    setRefreshing(false);
  }, [refetch, refresh]);
  return (
    <Screen>
      <ScrollView
        showsVerticalScrollIndicator={false}
        testID="now-scroll"
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={colors.text}
            colors={[colors.text]}
            progressBackgroundColor={colors.surface}
          />
        }
      >
        <NowContent state={state} onRetry={() => void refetch()} />
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { paddingBottom: 24 },
});

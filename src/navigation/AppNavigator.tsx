import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Bookmark, BookOpen, Settings } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  DarkTheme,
  DefaultTheme,
  NavigationContainer,
} from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator, type BottomTabBarProps } from '@react-navigation/bottom-tabs';
import { LibraryScreen } from '../screens/LibraryScreen';
import { BookmarksScreen } from '../screens/BookmarksScreen';
import { SettingsScreen } from '../screens/SettingsScreen';
import { ModelSetupScreen } from '../screens/ModelSetupScreen';
import { ImportBookScreen } from '../screens/ImportBookScreen';
import { BookDetailsScreen } from '../screens/BookDetailsScreen';
import { ReaderScreen } from '../screens/ReaderScreen';
import { TextPreviewScreen } from '../screens/TextPreviewScreen';
import { StorageScreen } from '../screens/StorageScreen';
import { BackupRestoreScreen } from '../screens/BackupRestoreScreen';
import { PrivacyAboutScreen } from '../screens/PrivacyAboutScreen';
import { MiniPlayer } from '../components/MiniPlayer';
import { useAppTheme } from '../theme/ThemeProvider';
import type { MainTabParamList, RootStackParamList } from '../types/navigation';

const Stack = createNativeStackNavigator<RootStackParamList>();
const Tabs = createBottomTabNavigator<MainTabParamList>();

const tabItems = {
  Library: { label: 'Library', Icon: BookOpen },
  Bookmarks: { label: 'Saved', Icon: Bookmark },
  Settings: { label: 'Settings', Icon: Settings },
} as const;

function LibraryDock({ state, navigation }: BottomTabBarProps) {
  const { colors } = useAppTheme();
  const insets = useSafeAreaInsets();

  return (
    <View style={[styles.dockFrame, { backgroundColor: colors.canvas, paddingBottom: insets.bottom + 8 }]}>
      <MiniPlayer />
      <View style={[styles.dock, { backgroundColor: colors.tabBar }]}>
        {state.routes.map((route, index) => {
          const item = tabItems[route.name as keyof typeof tabItems];
          const selected = state.index === index;
          const color = selected ? colors.onAction : colors.inkMuted;
          return (
            <Pressable
              key={route.key}
              accessibilityRole="tab"
              accessibilityLabel={item.label}
              accessibilityState={{ selected }}
              onPress={() => {
                const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
                if (!selected && !event.defaultPrevented) navigation.navigate(route.name);
              }}
              onLongPress={() => navigation.emit({ type: 'tabLongPress', target: route.key })}
              style={[styles.tab, selected && { backgroundColor: colors.action }]}
            >
              <item.Icon size={20} color={color} strokeWidth={1.9} />
              <Text style={[styles.tabLabel, { color }]} numberOfLines={1}>{item.label}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

function renderLibraryDock(props: BottomTabBarProps) {
  return <LibraryDock {...props} />;
}

function MainTabs() {
  return (
    <Tabs.Navigator
      initialRouteName="Library"
      screenOptions={{ headerShown: false }}
      tabBar={renderLibraryDock}
    >
      <Tabs.Screen name="Library" component={LibraryScreen} />
      <Tabs.Screen name="Bookmarks" component={BookmarksScreen} options={{ title: 'Saved' }} />
      <Tabs.Screen name="Settings" component={SettingsScreen} />
    </Tabs.Navigator>
  );
}

export function AppNavigator() {
  const { colors, isDark } = useAppTheme();
  const navigationTheme = {
    ...(isDark ? DarkTheme : DefaultTheme),
    colors: {
      ...(isDark ? DarkTheme.colors : DefaultTheme.colors),
      primary: colors.brand,
      background: colors.canvas,
      card: colors.surface,
      text: colors.ink,
      border: colors.border,
      notification: colors.listen,
    },
  };

  return (
    <NavigationContainer theme={navigationTheme}>
      <Stack.Navigator
        screenOptions={{
          headerStyle: { backgroundColor: colors.canvas },
          headerTintColor: colors.ink,
          headerShadowVisible: false,
          contentStyle: { backgroundColor: colors.canvas },
          headerTitleStyle: { fontSize: 17, fontWeight: '700' },
        }}
      >
        <Stack.Screen
          name="MainTabs"
          component={MainTabs}
          options={{ headerShown: false }}
        />
        <Stack.Screen
          name="ModelSetup"
          component={ModelSetupScreen}
          options={{ title: 'Voice model' }}
        />
        <Stack.Screen
          name="ImportBook"
          component={ImportBookScreen}
          options={{ headerShown: false, presentation: 'transparentModal', contentStyle: { backgroundColor: 'transparent' } }}
        />
        <Stack.Screen
          name="BookDetails"
          component={BookDetailsScreen}
          options={{ headerShown: false }}
        />
        <Stack.Screen
          name="Reader"
          component={ReaderScreen}
          options={{ headerShown: false }}
        />
        <Stack.Screen
          name="TextPreview"
          component={TextPreviewScreen}
          options={{ title: 'Prepared text' }}
        />
        <Stack.Screen
          name="Storage"
          component={StorageScreen}
          options={{ title: 'Storage manager' }}
        />
        <Stack.Screen
          name="BackupRestore"
          component={BackupRestoreScreen}
          options={{ title: 'Backup & restore' }}
        />
        <Stack.Screen
          name="PrivacyAbout"
          component={PrivacyAboutScreen}
          options={{ title: 'Privacy & about' }}
        />
      </Stack.Navigator>
    </NavigationContainer>
  );
}

const styles = StyleSheet.create({
  dockFrame: { paddingTop: 4, paddingHorizontal: 12 },
  dock: { flexDirection: 'row', alignItems: 'center', gap: 6, padding: 6, borderRadius: 32 },
  tab: { flex: 1, minHeight: 48, paddingVertical: 5, justifyContent: 'center', alignItems: 'center', gap: 2, borderRadius: 25 },
  tabLabel: { fontSize: 11, fontWeight: '700' },
});

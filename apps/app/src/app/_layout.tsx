import { useEffect } from 'react';
import { reloadAppAsync } from 'expo';
import type { ErrorBoundaryProps } from 'expo-router';
import { Platform, Pressable, Text, useColorScheme, View } from 'react-native';
import { getStore } from '../data/store';
import { langOf, STRINGS, type Strings } from '../lib/strings';
import '../ui/web.css';
import { palettes } from '../ui/theme';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { useFonts } from 'expo-font';
import { IBMPlexSans_400Regular, IBMPlexSans_500Medium, IBMPlexSans_600SemiBold, IBMPlexSans_700Bold } from '@expo-google-fonts/ibm-plex-sans';
import {
  IBMPlexSansArabic_400Regular,
  IBMPlexSansArabic_500Medium,
  IBMPlexSansArabic_600SemiBold,
  IBMPlexSansArabic_700Bold,
} from '@expo-google-fonts/ibm-plex-sans-arabic';
import { useAppReady } from '../data/hooks';
import { ThemeProvider, useTheme } from '../ui/ThemeProvider';
import { ToastProvider } from '../ui/Toast';

void SplashScreen.preventAutoHideAsync().catch(() => {});

export default function RootLayout() {
  const [fonts] = useFonts({
    IBMPlexSans_400Regular,
    IBMPlexSans_500Medium,
    IBMPlexSans_600SemiBold,
    IBMPlexSans_700Bold,
    IBMPlexSansArabic_400Regular,
    IBMPlexSansArabic_500Medium,
    IBMPlexSansArabic_600SemiBold,
    IBMPlexSansArabic_700Bold,
  });
  const ready = useAppReady();
  const loaded = (fonts || Platform.OS === 'web') && ready !== 'loading';

  useEffect(() => {
    if (!loaded) return;
    void SplashScreen.hideAsync().catch(() => {});
    hideWebBootShell();
  }, [loaded]);

  if (!loaded) return null;
  // Storage could not be opened (full disk, blocked IndexedDB in private mode...): say so instead of a blank screen.
  if (ready === 'error') return <Failure message={fallbackStrings().storageErrorBody} />;
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <ThemeProvider>
          <ToastProvider>
            <Navigator />
          </ToastProvider>
        </ThemeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

function Navigator() {
  const { c, rtl } = useTheme();
  return (
    <>
      <StatusBar style={c.scheme === 'dark' ? 'light' : 'dark'} />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: c.bg }, animation: rtl ? 'slide_from_left' : 'slide_from_right' }}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="welcome" options={{ animation: 'fade' }} />
        <Stack.Screen name="session" options={{ animation: 'slide_from_bottom', gestureEnabled: false }} />
      </Stack>
    </>
  );
}

/** public/index.html paints a themed logo before the bundle runs; fade it out once the app is up. */
function hideWebBootShell() {
  if (Platform.OS !== 'web' || typeof document === 'undefined') return;
  const shell = document.getElementById('hq-boot');
  if (!shell) return;
  shell.classList.add('hq-gone');
  setTimeout(() => shell.remove(), 260);
}

function fallbackStrings(): Strings {
  try {
    return STRINGS[langOf(getStore().personal.getMap('settings').get('lang'))];
  } catch {
    return STRINGS[langOf(undefined)];
  }
}

/** Plain on purpose: it must render even when the theme or fonts are what broke. */
function Failure({ message, onRetry }: { message: string; onRetry?: () => void }) {
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const c = palettes[scheme];
  const t = fallbackStrings();
  const retry = onRetry ?? (() => void reloadAppAsync('storage failed'));
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, backgroundColor: c.bg }}>
      <Text accessibilityRole="header" style={{ fontSize: 20, fontWeight: '600', color: c.text, textAlign: 'center' }}>
        {t.errorTitle}
      </Text>
      <Text style={{ fontSize: 15, lineHeight: 22, color: c.muted, textAlign: 'center', marginTop: 8, maxWidth: 360 }}>{message}</Text>
      <Pressable
        accessibilityRole="button"
        onPress={retry}
        style={{ marginTop: 24, height: 46, paddingHorizontal: 22, borderRadius: 12, justifyContent: 'center', backgroundColor: c.accent }}
      >
        <Text style={{ color: c.accentText, fontSize: 15, fontWeight: '600' }}>{t.reload}</Text>
      </Pressable>
    </View>
  );
}

/** expo-router shows this when any screen throws while rendering. Details stay in the console. */
export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  useEffect(() => {
    console.error('[halaqa] screen crashed', error);
    void SplashScreen.hideAsync().catch(() => {});
    hideWebBootShell();
  }, [error]);
  return <Failure message={fallbackStrings().errorBody} onRetry={() => void retry()} />;
}

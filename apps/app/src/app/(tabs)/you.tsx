import { useMemo, useState } from 'react';
import { StyleSheet, TextInput, View, type GestureResponderEvent } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { router } from 'expo-router';
import * as Clipboard from 'expo-clipboard';
import { KeyRound, Minus, Plus } from '../../ui/icons';
import { forecast, maturity, retention, reviewsPerDay, SETTINGS_LIMITS, streak, updateProfile, updateSettings } from '@halaqa/core';
import { useDecks, useNow, useProfile, useReviewData } from '../../data/hooks';
import { setSetting } from '../../data/settings';
import { getStore } from '../../data/store';
import { useT } from '../../lib/i18n';
import { usePageTitle } from '../../lib/usePageTitle';
import { percent, weekday } from '../../lib/format';
import { useInputStyle } from '../../ui/Field';
import { Avatar } from '../../ui/Avatar';
import { Button } from '../../ui/Button';
import { useToast } from '../../ui/Toast';
import { Logo } from '../../ui/Logo';
import { PressableScale } from '../../ui/Pressable';
import { Screen, TAB_BAR_SPACE } from '../../ui/Screen';
import { Section } from '../../ui/Section';
import { T } from '../../ui/Text';
import { useAction } from '../../ui/useAction';
import { radius, space, STAGGER_MS } from '../../ui/theme';
import { useTheme, type ThemeMode } from '../../ui/ThemeProvider';

export default function You() {
  const t = useT();
  usePageTitle(t.tabYou);
  const { c } = useTheme();
  const profile = useProfile();
  const { reviews, log, settings } = useReviewData();
  const decks = useDecks();
  // Refreshed every minute, so "today" is still today when the app stays open past midnight.
  const now = useNow();

  const stats = useMemo(() => {
    const keys = decks.flatMap((d) => d.cards.map((card) => `${d.groupId}/${card.id}`));
    const states = keys.map((k) => reviews[k]);
    return {
      streak: streak(log, now),
      retention: retention(log, now),
      today: reviewsPerDay(log, now, 1)[0]?.count ?? 0,
      total: keys.length,
      heat: reviewsPerDay(log, now, 84),
      forecast: forecast(states.filter((s): s is NonNullable<typeof s> => !!s), now, 7),
      maturity: maturity(states),
    };
  }, [decks, reviews, log, now]);

  return (
    <Screen bottomInset={TAB_BAR_SPACE}>
      <View style={styles.header}>
        <Avatar name={profile.name} color={profile.color} size={52} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <T variant="title" numberOfLines={1} accessibilityRole="header">
            {profile.name}
          </T>
          <T variant="caption" tone="muted">
            {t.stats}
          </T>
        </View>
      </View>

      <View style={styles.grid}>
        {[
          { label: t.streak, value: String(stats.streak) },
          { label: t.reviewsToday, value: String(stats.today) },
          { label: t.retention, value: stats.retention == null ? '—' : percent(stats.retention) },
          { label: t.totalCards, value: String(stats.total) },
        ].map((s, i) => (
          <Animated.View key={s.label} accessible accessibilityLabel={`${s.label}: ${s.value}`} entering={FadeInDown.springify().damping(18).delay(i * STAGGER_MS)} style={[styles.tile, { backgroundColor: c.surface, borderColor: c.border }]}>
            <T variant="title" style={{ fontVariant: ['tabular-nums'] }}>
              {s.value}
            </T>
            <T variant="caption" tone="muted">
              {s.label}
            </T>
          </Animated.View>
        ))}
      </View>

      <Section title={t.last12Weeks}>
        <Heatmap days={stats.heat} />
      </Section>

      <Section title={t.next7Days}>
        {stats.forecast.some((v) => v > 0) ? (
          <Forecast values={stats.forecast} now={now} />
        ) : (
          <T tone="muted" variant="caption">
            {t.next7Empty}
          </T>
        )}
      </Section>

      <Section title={t.maturityTitle}>
        <MaturityBar m={stats.maturity} />
      </Section>

      <Settings settings={settings} />

      <Section title={t.about}>
        <View style={[styles.about, { backgroundColor: c.surface, borderColor: c.border }]}>
          <Logo size={40} />
          <T variant="caption" tone="muted" style={{ flex: 1 }}>
            {t.aboutBody}
          </T>
        </View>
      </Section>
    </Screen>
  );
}

function Heatmap({ days }: { days: { day: number; count: number }[] }) {
  const { c } = useTheme();
  const t = useT();
  const max = Math.max(1, ...days.map((d) => d.count));
  const total = days.reduce((n, d) => n + d.count, 0);
  // Columns are weeks, rows are weekdays, newest week last.
  const weeks: { day: number; count: number }[][] = [];
  for (let i = 0; i < days.length; i += 7) weeks.push(days.slice(i, i + 7));
  return (
    <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.border }]} accessible accessibilityRole="image" accessibilityLabel={t.reviewsIn12Weeks(total)}>
      <View style={styles.heat}>
        {weeks.map((w, wi) => (
          <View key={wi} style={styles.heatCol}>
            {w.map((d) => {
              const level = d.count === 0 ? 0 : Math.ceil((d.count / max) * 4);
              return (
                <View
                  key={d.day}
                  style={[
                    styles.heatCell,
                    { backgroundColor: level === 0 ? c.border : c.accent, opacity: level === 0 ? 1 : 0.25 + level * 0.1875 },
                  ]}
                />
              );
            })}
          </View>
        ))}
      </View>
      <T variant="caption" tone="muted" style={{ marginTop: space.md }}>
        {t.reviewsIn12Weeks(total)}
      </T>
    </View>
  );
}

function Forecast({ values, now }: { values: number[]; now: number }) {
  const { c, lang } = useTheme();
  const t = useT();
  const max = Math.max(1, ...values);
  const today = new Date(now);
  // Built from the calendar date: adding 24 hours lands on the wrong day when the clocks change.
  const dayAt = (i: number) => new Date(today.getFullYear(), today.getMonth(), today.getDate() + i, 12).getTime();
  return (
    <View style={[styles.card, styles.bars, { backgroundColor: c.surface, borderColor: c.border }]}>
      {values.map((v, i) => (
        <View key={i} accessible accessibilityLabel={`${weekday(dayAt(i), lang, 'long')}: ${t.cardsCount(v)}`} style={styles.barCol}>
          <T variant="micro" tone="muted" align="center">
            {v || ''}
          </T>
          <View style={styles.barTrack}>
            <View style={[styles.bar, { height: `${Math.max(4, (v / max) * 100)}%`, backgroundColor: v ? c.accent : c.sunken }]} />
          </View>
          <T variant="micro" align="center" tone={i === 0 ? 'accent' : 'faint'}>
            {weekday(dayAt(i), lang)}
          </T>
        </View>
      ))}
    </View>
  );
}

function MaturityBar({ m }: { m: { new: number; learning: number; young: number; mature: number } }) {
  const t = useT();
  const { c } = useTheme();
  const total = Math.max(1, m.new + m.learning + m.young + m.mature);
  const parts = [
    { label: t.mNew, value: m.new, color: c.info },
    { label: t.mLearning, value: m.learning, color: c.warn },
    { label: t.mYoung, value: m.young, color: '#30A46C' },
    { label: t.mMature, value: m.mature, color: c.accent },
  ];
  return (
    <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.border }]}>
      <View style={[styles.stack, { backgroundColor: c.sunken }]}>
        {parts.map((p) => (p.value ? <View key={p.label} style={{ flex: p.value / total, backgroundColor: p.color }} /> : null))}
      </View>
      <View style={styles.legend}>
        {parts.map((p) => (
          <View key={p.label} accessible accessibilityLabel={`${p.label}: ${p.value}`} style={styles.legendItem}>
            <View style={[styles.dot, { backgroundColor: p.color }]} />
            <T variant="caption" tone="muted">
              {p.label}
            </T>
            <T variant="caption" weight={600}>
              {p.value}
            </T>
          </View>
        ))}
      </View>
    </View>
  );
}

function Segmented<V extends string>({ label, value, options, onChange }: { label: string; value: V; options: { value: V; label: string }[]; onChange: (v: V, e: GestureResponderEvent) => void }) {
  const { c } = useTheme();
  return (
    <View style={[styles.segment, { backgroundColor: c.sunken }]} accessibilityRole="radiogroup" accessibilityLabel={label}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <PressableScale
            key={o.value}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
            onPress={(e) => onChange(o.value, e)}
            style={[styles.segItem, on ? { backgroundColor: c.surface, shadowColor: '#000', shadowOpacity: 0.08, shadowRadius: 6, shadowOffset: { width: 0, height: 2 }, elevation: 2 } : null]}
          >
            <T variant="caption" weight={600} align="center" tone={on ? 'text' : 'muted'}>
              {o.label}
            </T>
          </PressableScale>
        );
      })}
    </View>
  );
}

function Settings({ settings }: { settings: { newPerDay: number; desiredRetention: number } }) {
  const t = useT();
  const { c, mode, setMode, lang } = useTheme();
  const profile = useProfile();
  const toast = useToast();
  const [, run] = useAction();
  const personal = getStore().personal;
  const [minNew, maxNew] = SETTINGS_LIMITS.newPerDay;
  const [minRetention, maxRetention] = SETTINGS_LIMITS.desiredRetention;
  return (
    <>
      <Section title={t.profile}>
        <T variant="caption" tone="muted" style={{ marginBottom: space.sm }}>
          {t.yourName}
        </T>
        {/* Starts again when the name changes elsewhere (restored profile, another device), or it would write the old one back. */}
        <NameField key={profile.name} name={profile.name} />
      </Section>
      <Section title={t.recoveryTitle}>
        <T tone="muted" style={{ marginBottom: space.md }}>
          {t.recoveryBody}
        </T>
        <View style={{ flexDirection: 'row', gap: space.sm, flexWrap: 'wrap' }}>
          <Button
            label={t.copyRecovery}
            kind="secondary"
            icon={<KeyRound size={17} color={c.text} />}
            onPress={() =>
              run(async () => {
                await Clipboard.setStringAsync(getStore().recoveryLink());
                toast(t.copied);
              })
            }
          />
          <Button label={t.restoreTitle} kind="ghost" onPress={() => router.push('/restore')} />
        </View>
      </Section>
      <Section title={t.appearance}>
        <Segmented<ThemeMode>
          label={t.appearance}
          value={mode}
          options={[
            { value: 'system', label: t.themeSystem },
            { value: 'light', label: t.themeLight },
            { value: 'dark', label: t.themeDark },
          ]}
          onChange={(v, e) => setMode(v, { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY })}
        />
        <View style={{ height: space.lg }} />
        <T variant="caption" tone="muted" style={{ marginBottom: space.sm }}>
          {t.language}
        </T>
        <Segmented<'en' | 'ar'>
          label={t.language}
          value={lang}
          options={[
            { value: 'en', label: 'English' },
            { value: 'ar', label: 'العربية' },
          ]}
          onChange={(v) => setSetting('lang', v)}
        />
      </Section>
      <Section title={t.study}>
        <View style={[styles.rowSetting, { backgroundColor: c.surface, borderColor: c.border }]}>
          <T style={{ flex: 1 }}>{t.newPerDay}</T>
          <Stepper label={t.newPerDay} value={settings.newPerDay} min={minNew} max={maxNew} step={5} onChange={(v) => updateSettings(personal, { newPerDay: v })} />
        </View>
        <View style={[styles.rowSetting, { backgroundColor: c.surface, borderColor: c.border, marginTop: space.sm }]}>
          <T style={{ flex: 1 }}>{t.targetRetention}</T>
          <Stepper
            label={t.targetRetention}
            value={Math.round(settings.desiredRetention * 100)}
            min={Math.round(minRetention * 100)}
            max={Math.round(maxRetention * 100)}
            step={1}
            format={(v) => `${v}%`}
            onChange={(v) => updateSettings(personal, { desiredRetention: v / 100 })}
          />
        </View>
      </Section>
    </>
  );
}

function NameField({ name }: { name: string }) {
  const t = useT();
  const input = useInputStyle();
  const [value, setValue] = useState(name);
  const commit = () => {
    const next = value.trim();
    // No name is not an option: show the current one again.
    if (!next) return setValue(name);
    if (next === name) return;
    const store = getStore();
    updateProfile(store.personal, { name: next });
    store.profile = { ...store.profile, name: next };
    store.syncMemberships();
  };
  return (
    <TextInput
      value={value}
      onChangeText={setValue}
      // Enter and tapping away both end here.
      onBlur={commit}
      returnKeyType="done"
      autoComplete="name"
      maxLength={40}
      style={input}
      accessibilityLabel={t.yourName}
    />
  );
}

function Stepper({ label, value, min, max, step, onChange, format }: { label: string; value: number; min: number; max: number; step: number; onChange: (v: number) => void; format?: (v: number) => string }) {
  const { c } = useTheme();
  const t = useT();
  const shown = format ? format(value) : String(value);
  const btn = (action: string, icon: React.ReactNode, next: number, disabled: boolean) => (
    <PressableScale accessibilityLabel={`${action}: ${label} (${shown})`} hitSlop={4} disabled={disabled} accessibilityState={{ disabled }} onPress={() => onChange(next)} style={[styles.stepBtn, { backgroundColor: c.sunken }]}>
      {icon}
    </PressableScale>
  );
  return (
    <View style={styles.stepper}>
      {btn(t.decrease, <Minus size={16} color={c.text} />, Math.max(min, value - step), value <= min)}
      <T weight={600} align="center" accessibilityLiveRegion="polite" style={{ minWidth: 44, fontVariant: ['tabular-nums'] }}>
        {shown}
      </T>
      {btn(t.increase, <Plus size={16} color={c.text} />, Math.min(max, value + step), value >= max)}
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: space.lg, marginBottom: space.xl },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  tile: { flexBasis: '47%', flexGrow: 1, padding: space.lg, borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth },
  card: { padding: space.lg, borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth },
  heat: { flexDirection: 'row', gap: 3 },
  // Grows with the phone's width, then stops: on a wide screen the weeks stay together.
  heatCol: { flex: 1, maxWidth: 24, gap: 3 },
  heatCell: { width: '100%', aspectRatio: 1, borderRadius: 4 },
  bars: { flexDirection: 'row', gap: space.sm, height: 150 },
  barCol: { flex: 1, alignItems: 'center', gap: 4 },
  barTrack: { flex: 1, width: '100%', maxWidth: 28, justifyContent: 'flex-end' },
  bar: { width: '100%', borderRadius: 6 },
  stack: { flexDirection: 'row', height: 12, borderRadius: 6, overflow: 'hidden' },
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: space.lg, marginTop: space.md },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  segment: { flexDirection: 'row', padding: 4, borderRadius: radius.md, gap: 4 },
  segItem: { flex: 1, minHeight: 40, paddingVertical: 6, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  rowSetting: { flexDirection: 'row', alignItems: 'center', paddingStart: space.lg, paddingEnd: space.sm, paddingVertical: space.sm, minHeight: 56, borderRadius: radius.md, borderWidth: StyleSheet.hairlineWidth },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  stepBtn: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  about: { flexDirection: 'row', gap: space.md, padding: space.lg, borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth, alignItems: 'flex-start' },
});

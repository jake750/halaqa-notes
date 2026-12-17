import { useMemo, useState } from 'react';
import { StyleSheet, TextInput, View, type GestureResponderEvent } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { router } from 'expo-router';
import * as Clipboard from 'expo-clipboard';
import { KeyRound, Minus, Plus } from '../../ui/icons';
import { forecast, maturity, retention, reviewsPerDay, streak, updateProfile, updateSettings } from '@halaqa/core';
import { useDecks, useProfile, useReviewData } from '../../data/hooks';
import { setSetting } from '../../data/settings';
import { getStore } from '../../data/store';
import { useT } from '../../lib/i18n';
import { percent } from '../../lib/format';
import { useInputStyle } from '../../ui/Field';
import { Avatar } from '../../ui/Avatar';
import { Button } from '../../ui/Button';
import { useToast } from '../../ui/Toast';
import { Logo } from '../../ui/Logo';
import { PressableScale } from '../../ui/Pressable';
import { Screen, TAB_BAR_SPACE } from '../../ui/Screen';
import { Section } from '../../ui/Section';
import { T } from '../../ui/Text';
import { radius, space, STAGGER_MS } from '../../ui/theme';
import { useTheme, type ThemeMode } from '../../ui/ThemeProvider';

const DAY = 86_400_000;

export default function You() {
  const t = useT();
  const { c, lang } = useTheme();
  const profile = useProfile();
  const { reviews, log, settings } = useReviewData();
  const decks = useDecks();
  const [now] = useState(() => Date.now());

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
          <T variant="title" numberOfLines={1}>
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
          { label: t.retention, value: stats.retention == null ? '—' : percent(stats.retention, lang) },
          { label: t.totalCards, value: String(stats.total) },
        ].map((s, i) => (
          <Animated.View key={s.label} entering={FadeInDown.springify().damping(18).delay(i * STAGGER_MS)} style={[styles.tile, { backgroundColor: c.surface, borderColor: c.border }]}>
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
  const max = Math.max(1, ...days.map((d) => d.count));
  // Columns are weeks, rows are weekdays, newest week last.
  const weeks: { day: number; count: number }[][] = [];
  for (let i = 0; i < days.length; i += 7) weeks.push(days.slice(i, i + 7));
  return (
    <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.border }]} accessibilityLabel={`${days.reduce((n, d) => n + d.count, 0)} reviews`}>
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
    </View>
  );
}

function Forecast({ values, now }: { values: number[]; now: number }) {
  const { c, lang } = useTheme();
  const max = Math.max(1, ...values);
  const fmt = new Intl.DateTimeFormat(lang, { weekday: 'narrow' });
  return (
    <View style={[styles.card, styles.bars, { backgroundColor: c.surface, borderColor: c.border }]}>
      {values.map((v, i) => (
        <View key={i} style={styles.barCol}>
          <T variant="micro" tone="muted">
            {v || ''}
          </T>
          <View style={[styles.barTrack]}>
            <View style={[styles.bar, { height: `${Math.max(4, (v / max) * 100)}%`, backgroundColor: v ? c.accent : c.sunken }]} />
          </View>
          <T variant="micro" tone={i === 0 ? 'accent' : 'faint'}>
            {fmt.format(now + i * DAY)}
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
          <View key={p.label} style={styles.legendItem}>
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

function Segmented<V extends string>({ value, options, onChange }: { value: V; options: { value: V; label: string }[]; onChange: (v: V, e: GestureResponderEvent) => void }) {
  const { c } = useTheme();
  return (
    <View style={[styles.segment, { backgroundColor: c.sunken }]} accessibilityRole="radiogroup">
      {options.map((o) => {
        const on = o.value === value;
        return (
          <PressableScale
            key={o.value}
            accessibilityRole="radio"
            accessibilityState={{ selected: on }}
            onPress={(e) => onChange(o.value, e)}
            style={[styles.segItem, on ? { backgroundColor: c.surface, shadowColor: '#000', shadowOpacity: 0.08, shadowRadius: 6, shadowOffset: { width: 0, height: 2 }, elevation: 2 } : null]}
          >
            <T variant="caption" weight={600} tone={on ? 'text' : 'muted'}>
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
  const input = useInputStyle();
  const toast = useToast();
  const [name, setName] = useState(profile.name);
  const commitName = () => {
    const v = name.trim();
    if (!v || v === profile.name) return;
    const store = getStore();
    updateProfile(store.personal, { name: v });
    store.profile = { ...store.profile, name: v };
    store.syncMemberships();
  };
  const personal = getStore().personal;
  return (
    <>
      <Section title={t.profile}>
        <T variant="caption" tone="muted" style={{ marginBottom: space.sm }}>
          {t.yourName}
        </T>
        <TextInput value={name} onChangeText={setName} onEndEditing={commitName} onBlur={commitName} onSubmitEditing={commitName} maxLength={40} style={input} accessibilityLabel={t.yourName} />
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
            onPress={async () => {
              await Clipboard.setStringAsync(getStore().recoveryLink());
              toast(t.copied);
            }}
          />
          <Button label={t.restoreTitle} kind="ghost" onPress={() => router.push('/restore')} />
        </View>
      </Section>
      <Section title={t.appearance}>
        <Segmented<ThemeMode>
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
          <Stepper value={settings.newPerDay} min={0} max={200} step={5} onChange={(v) => updateSettings(personal, { newPerDay: v })} />
        </View>
        <View style={[styles.rowSetting, { backgroundColor: c.surface, borderColor: c.border, marginTop: space.sm }]}>
          <T style={{ flex: 1 }}>{t.targetRetention}</T>
          <Stepper
            value={Math.round(settings.desiredRetention * 100)}
            min={70}
            max={97}
            step={1}
            format={(v) => `${v}%`}
            onChange={(v) => updateSettings(personal, { desiredRetention: v / 100 })}
          />
        </View>
      </Section>
    </>
  );
}

function Stepper({ value, min, max, step, onChange, format }: { value: number; min: number; max: number; step: number; onChange: (v: number) => void; format?: (v: number) => string }) {
  const { c } = useTheme();
  const btn = (label: string, icon: React.ReactNode, next: number, disabled: boolean) => (
    <PressableScale accessibilityLabel={label} disabled={disabled} onPress={() => onChange(next)} style={[styles.stepBtn, { backgroundColor: c.sunken }]}>
      {icon}
    </PressableScale>
  );
  return (
    <View style={styles.stepper}>
      {btn('Decrease', <Minus size={16} color={c.text} />, Math.max(min, value - step), value <= min)}
      <T weight={600} style={{ minWidth: 44, textAlign: 'center', fontVariant: ['tabular-nums'] }}>
        {format ? format(value) : value}
      </T>
      {btn('Increase', <Plus size={16} color={c.text} />, Math.min(max, value + step), value >= max)}
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: space.lg, marginBottom: space.xl },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  tile: { flexBasis: '47%', flexGrow: 1, padding: space.lg, borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth },
  card: { padding: space.lg, borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth },
  heat: { flexDirection: 'row', gap: 3, justifyContent: 'space-between' },
  heatCol: { flex: 1, gap: 3, alignItems: 'center' },
  heatCell: { width: '100%', aspectRatio: 1, borderRadius: 4, maxWidth: 20 },
  bars: { flexDirection: 'row', gap: space.sm, height: 150 },
  barCol: { flex: 1, alignItems: 'center', gap: 4 },
  barTrack: { flex: 1, width: '100%', maxWidth: 28, justifyContent: 'flex-end' },
  bar: { width: '100%', borderRadius: 6 },
  stack: { flexDirection: 'row', height: 12, borderRadius: 6, overflow: 'hidden' },
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: space.lg, marginTop: space.md },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  segment: { flexDirection: 'row', padding: 4, borderRadius: radius.md, gap: 4 },
  segItem: { flex: 1, height: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  rowSetting: { flexDirection: 'row', alignItems: 'center', paddingStart: space.lg, paddingEnd: space.sm, height: 56, borderRadius: radius.md, borderWidth: StyleSheet.hairlineWidth },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  stepBtn: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  about: { flexDirection: 'row', gap: space.md, padding: space.lg, borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth, alignItems: 'flex-start' },
});

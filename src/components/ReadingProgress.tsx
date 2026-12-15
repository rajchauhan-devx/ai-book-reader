import React, {useCallback, useState} from 'react';
import {NativeModules, Pressable, Text, View} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {useFocusEffect} from '@react-navigation/native';
import {ChevronDown, ChevronUp} from 'lucide-react-native';
import {useAppTheme} from '../theme/ThemeProvider';
import {narrationPipelineService} from '../services/narrationPipeline';
import type {Book} from '../types/library';

export function listeningTime(minutes: number, progress: number, speed: number) {
  if (progress >= 100) return 'Finished';
  if (!minutes) return '';
  const left = Math.ceil(minutes * (1 - progress / 100) / Math.max(0.75, speed));
  return '~' + (left >= 60 ? Math.floor(left / 60) + 'h ' : '') + (left % 60) + 'm left';
}

export function BookProgress({book, dark = false}: {book: Book; dark?: boolean}) {
  const {colors} = useAppTheme();
  const [speed, setSpeed] = useState(1);
  useFocusEffect(useCallback(() => {
    let mounted = true;
    if (book.estimatedMinutes) narrationPipelineService.getPreferences(book.id)
      .then(prefs => {if (mounted) setSpeed(prefs.speed);}).catch(() => {});
    return () => {mounted = false;};
  }, [book.id, book.estimatedMinutes]));
  const time = listeningTime(book.estimatedMinutes ?? 0, book.progress, speed);
  return <View style={{gap: 5, width: '100%', marginTop: dark ? 10 : 4}}>
    <View style={{height: 4, borderRadius: 4, overflow: 'hidden', backgroundColor: dark ? '#53566B' : colors.border}}>
      <View style={{height: 4, width: (book.progress + '%') as `${number}%`, backgroundColor: dark ? '#DEF85D' : colors.brand}} />
    </View>
    <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={{fontSize: 11, fontWeight: '500', color: dark ? '#E8E9F4' : colors.inkMuted}}>
      {book.progress >= 100 ? 'Finished' : book.progress + '%' + (time ? ' · ' + time : '')}
    </Text>
  </View>;
}

const GOAL = '@ai-book-reader/reading-goal';
const goals = [5, 10, 15, 20, 30, 45, 60];
function elapsed(ms: number) {
  const minutes = Math.floor(ms / 60000);
  return (minutes >= 60 ? Math.floor(minutes / 60) + 'h ' : '') + minutes % 60 + 'm';
}

export function ReadingStats({books}: {books: Book[]}) {
  const {colors} = useAppTheme();
  const [open, setOpen] = useState(false);
  const [goal, setGoal] = useState(20);
  const [stats, setStats] = useState({today: 0, listen: 0, read: 0});
  useFocusEffect(useCallback(() => {
    let active = true;
    const load = () => NativeModules.StorageBackup?.readingTime?.().then((result: typeof stats) => {
      if (active && result) setStats(result);
    }).catch(() => {});
    load();
    AsyncStorage.getItem(GOAL)?.then(value => {if (active && goals.includes(Number(value))) setGoal(Number(value));}).catch(() => {});
    const timer = setInterval(load, 30000);
    return () => { active = false; clearInterval(timer); };
  }, []));
  const today = Math.floor(stats.today / 60000);
  const Icon = open ? ChevronUp : ChevronDown;
  return <View style={{backgroundColor: colors.surfaceMuted, paddingHorizontal: 14, borderRadius: 16}}>
    <Pressable accessibilityRole="button" accessibilityLabel="Reading statistics and daily goal"
      accessibilityState={{expanded: open}} onPress={() => setOpen(!open)}
      style={{flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48}}>
      <Text style={{fontWeight: '600', fontSize: 13, color: colors.ink}}>{today >= goal ? 'Goal reached' : 'Today'}</Text>
      <View style={{height: 5, borderRadius: 4, backgroundColor: colors.border, flex: 1, overflow: 'hidden'}}>
        <View style={{backgroundColor: colors.brand, height: 5, width: (Math.min(100, stats.today / (goal * 600)) + '%') as `${number}%`}} />
      </View>
      <Text style={{color: colors.inkMuted, fontSize: 12}}>{today} / {goal} min</Text>
      <Icon size={16} color={colors.inkMuted} />
    </Pressable>
    {open && <View style={{paddingBottom: 14, gap: 12}}>
      <View style={{flexDirection: 'row', justifyContent: 'space-between'}}>
        {[['Reading', elapsed(stats.read)], ['Listening', elapsed(stats.listen)], ['Finished', String(books.filter(b => b.progress === 100).length)]].map(([label, value]) =>
          <View key={label}><Text style={{fontWeight: '700', fontSize: 20, color: colors.ink}}>{value}</Text>
            <Text style={{fontSize: 12, color: colors.inkMuted}}>{label}</Text></View>)}
      </View>
      <Text style={{fontSize: 12, color: colors.inkMuted}}>Daily goal in minutes · Time on this device</Text>
      <View style={{flexDirection: 'row', gap: 6, flexWrap: 'wrap'}}>{goals.map(minutes =>
        <Pressable key={minutes} accessibilityRole="radio" accessibilityState={{selected: goal === minutes}}
          onPress={() => {setGoal(minutes); AsyncStorage.setItem(GOAL, String(minutes)).catch(() => {});}}
          style={{backgroundColor: goal === minutes ? colors.action : colors.surface, minWidth: 38, alignItems: 'center', borderRadius: 20, paddingVertical: 10}}>
          <Text style={{color: goal === minutes ? colors.onAction : colors.ink}}>{minutes}</Text>
        </Pressable>)}</View>
    </View>}
  </View>;
}

import React, {useState} from 'react';
import {Alert, NativeModules, Pressable, Text, TextInput, View} from 'react-native';
import {useAppTheme} from '../theme/ThemeProvider';
import {AppButton} from './AppButton';

export function OnlineVoice({bookId, voice, onChange}: {
  bookId: string; voice: string; onChange: (voice: string) => void;
}) {
  const {colors} = useAppTheme();
  const [open, setOpen] = useState(false);
  const [region, setRegion] = useState('');
  const [secret, setSecret] = useState('');
  const [choice, setChoice] = useState('en-US-JennyNeural');
  const [busy, setBusy] = useState(false);
  const field = {padding: 12, color: colors.ink, backgroundColor: colors.surfaceMuted, borderRadius: 12};
  const save = async (id: string) => {
    setBusy(true);
    try {
      await NativeModules.NarrationEngine.setOnlineVoice(bookId, id, region.trim().toLowerCase(), secret.trim());
      setSecret('');
      setOpen(false);
      onChange(id);
    } catch (e: any) { Alert.alert('Online voice unavailable', e.message); }
    finally { setBusy(false); }
  };
  return <View style={{gap: 10, marginTop: 16}}>
    <Pressable accessibilityRole="button" accessibilityState={{expanded: open}}
      onPress={() => setOpen(v => !v)} style={field}>
      <Text style={{fontWeight: '600', color: colors.ink}}>Online voice · {voice || 'Off'}</Text>
      <Text style={{color: colors.inkMuted, marginTop: 4}}>Optional Azure Speech · Your own subscription</Text>
    </Pressable>
    {voice ? <AppButton label="Return to offline narration" disabled={busy} onPress={() => save('')} /> : null}
    {open && <>
      <Text style={{color: colors.inkMuted}}>Online narration sends passages from this book to Microsoft, including upcoming audio. Your account may be charged. The key is encrypted on this device and excluded from backups.</Text>
      <View style={{flexDirection: 'row', flexWrap: 'wrap', gap: 6}}>
        {['en-US-JennyNeural', 'en-US-GuyNeural', 'en-GB-SoniaNeural', 'en-GB-RyanNeural'].map(id =>
          <Pressable key={id} accessibilityRole="radio" accessibilityState={{selected: choice === id}}
            style={[field, choice === id && {backgroundColor: colors.brandSoft}]} onPress={() => setChoice(id)}>
            <Text style={{color: colors.ink}}>{id.slice(6, -6)} · {id.slice(3,5)}</Text>
          </Pressable>)}
      </View>
      <TextInput style={field} value={region} onChangeText={setRegion} autoCapitalize="none" autoCorrect={false}
        placeholder="Region, e.g. eastus" placeholderTextColor={colors.inkMuted} accessibilityLabel="Azure Speech region" />
      <TextInput style={field} value={secret} onChangeText={setSecret} secureTextEntry autoCapitalize="none" autoCorrect={false}
        placeholder="Azure Speech key" placeholderTextColor={colors.inkMuted} accessibilityLabel="Azure Speech key" />
      <AppButton label="Enable for this book" disabled={busy || !region || !secret} onPress={() =>
        Alert.alert('Use Azure Speech for this book?', 'Microsoft will receive text for playback and audio preparation. Usage may cost money.',
          [{text: 'Cancel', style: 'cancel'}, {text: 'Enable', onPress: () => save(choice)}])} />
    </>}
  </View>;
}

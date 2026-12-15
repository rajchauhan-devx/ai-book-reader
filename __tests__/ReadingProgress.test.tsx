import {listeningTime} from '../src/components/ReadingProgress';
import {narrationPipelineService} from '../src/services/narrationPipeline';
import AsyncStorage from '@react-native-async-storage/async-storage';

test('remaining time uses the playback rate and current progress', () => {
  expect(listeningTime(180, 50, 1.5)).toBe('~1h 0m left');
  expect(listeningTime(120, 75, 1)).toBe('~30m left');
  expect(listeningTime(45, 100, 1)).toBe('Finished');
  expect(listeningTime(0, 15, 1)).toBe('');
});

test('a narrator override belongs to one book', async () => {
  const data = new Map<string, string>();
  const read = jest.spyOn(AsyncStorage, 'getItem').mockImplementation(async key => data.get(key) ?? null);
  const save = jest.spyOn(AsyncStorage, 'setItem').mockImplementation(async (key, value) => {data.set(key, value);});
  try {
    await narrationPipelineService.savePreferences({voiceId: 'af_bella', speed: 1.05});
    await narrationPipelineService.savePreferences({voiceId: 'bm_george', speed: 0.95}, 'one');
    expect(await narrationPipelineService.getPreferences('one')).toMatchObject({voiceId: 'bm_george', speed: 0.95});
    expect(await narrationPipelineService.getPreferences('two')).toMatchObject({voiceId: 'af_bella', speed: 1.05});
  } finally { read.mockRestore(); save.mockRestore(); }
});

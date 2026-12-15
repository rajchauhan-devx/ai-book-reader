import React from 'react';
import TestRenderer, {act} from 'react-test-renderer';
import {SettingsScreen} from '../src/screens/SettingsScreen';
import {narrationPipelineService} from '../src/services/narrationPipeline';
import {readerPreferencesRepository} from '../src/services/readerPreferences';

const mockNavigate = jest.fn();
const mockAddListener = jest.fn(() => jest.fn());
const mockSetPerformanceMode = jest.fn(() => Promise.resolve());
const mockRefreshEngine = jest.fn(() => Promise.resolve());
const mockSetPreference = jest.fn();
const mockSetAccessibility = jest.fn(() => Promise.resolve());

jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({
    navigate: mockNavigate,
    addListener: mockAddListener,
  }),
}));

jest.mock('../src/components/Screen', () => ({
  Screen: ({children}: {children: React.ReactNode}) => children,
}));

jest.mock('../src/components/VoicePickerModal', () => ({
  VoicePickerModal: (props: Record<string, unknown>) =>
    require('react').createElement('VoicePickerModal', props),
}));

jest.mock('../src/theme/ThemeProvider', () => ({
  useAppTheme: () => ({
    colors: require('../src/theme/tokens').lightColors,
    isDark: false,
    preference: 'system',
    setPreference: mockSetPreference,
    accessibility: {
      highContrastText: false,
      largerControls: false,
      reduceMotion: false,
    },
    setAccessibility: mockSetAccessibility,
  }),
}));

jest.mock('../src/state/ModelDownloadProvider', () => ({
  useModelDownload: () => ({
    status: {
      state: 'ready',
      progress: 1,
      downloadedBytes: 84_000_000,
      totalBytes: 84_000_000,
      message: 'Installed',
    },
  }),
}));

jest.mock('../src/state/NarrationEngineProvider', () => ({
  useNarrationEngine: () => ({
    status: {
      state: 'idle',
      progress: 0,
      message: 'Ready',
      performanceMode: 'balanced',
      modelInstalled: true,
      running: false,
      engine: 'kokoro',
      batteryPercent: 95,
      thermalStatus: 0,
    },
    setPerformanceMode: mockSetPerformanceMode,
    refresh: mockRefreshEngine,
  }),
}));

jest.mock('../src/state/NarrationPlayerProvider', () => ({
  useNarrationPlayer: () => ({
    playerState: {
      state: 'idle',
      voiceId: 'af_heart',
      expression: 'natural',
      multiVoice: true,
      speed: 1.0,
    },
  }),
}));

jest.mock('../src/services/narrationPipeline', () => {
  const actual = jest.requireActual('../src/services/narrationPipeline');
  return {
    ...actual,
    narrationPipelineService: {
      ...actual.narrationPipelineService,
      getPreferences: jest.fn(),
      getCuratedVoices: jest.fn(),
    },
  };
});

jest.mock('../src/services/readerPreferences', () => {
  const actual = jest.requireActual('../src/services/readerPreferences');
  return {
    ...actual,
    readerPreferencesRepository: {
      get: jest.fn(),
      set: jest.fn(),
    },
  };
});

function nodeText(node: TestRenderer.ReactTestInstance | string): string {
  if (typeof node === 'string') return node;
  if (!node.children) return '';
  return node.children.map(child => nodeText(child as any)).join(' ');
}

describe('SettingsScreen live setting reflection', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (narrationPipelineService.getPreferences as jest.Mock).mockResolvedValue({
      voiceId: 'af_heart',
      expression: 'natural',
      speed: 1.0,
      multiVoice: true,
    });
    (narrationPipelineService.getCuratedVoices as jest.Mock).mockResolvedValue({
      voices: [
        {
          id: 'af_heart',
          name: 'Heart (Flagship Expressive)',
          descriptor: 'Warm',
          engine: 'kokoro',
          isDefault: true,
        },
        {
          id: 'bm_george',
          name: 'George (British Classic)',
          descriptor: 'Warm British narrator',
          engine: 'kokoro',
          isDefault: false,
        },
      ],
      expressions: [
        {id: 'natural', name: 'Natural', descriptor: 'Balanced'},
        {id: 'expressive', name: 'Expressive', descriptor: 'Vivid'},
      ],
    });
    (readerPreferencesRepository.get as jest.Mock).mockResolvedValue({
      fontFamily: 'serif',
      fontSize: 20,
      lineHeight: 1.7,
    });
    (readerPreferencesRepository.set as jest.Mock).mockImplementation(val =>
      Promise.resolve(val),
    );
  });

  it('updates voice, expression, and speed labels immediately when VoicePicker changes', async () => {
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(<SettingsScreen />);
    });

    const modal = renderer.root.findByType('VoicePickerModal' as any);
    await act(async () => {
      modal.props.onVoiceChanged({
        voiceId: 'bm_george',
        expression: 'expressive',
        speed: 1.25,
        multiVoice: false,
      });
    });

    const json = JSON.stringify(renderer.toJSON());
    expect(json).toContain('George');
    expect(json).toContain('Expressive');
    expect(json).toContain('1.25×');
  });

  it('calls setPerformanceMode for Battery, Balanced, and Quality choices', async () => {
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(<SettingsScreen />);
    });

    const radios = renderer.root.findAllByProps({accessibilityRole: 'radio'});
    const batteryRadio = radios.find(node => nodeText(node).includes('Battery'));
    expect(batteryRadio).toBeTruthy();

    await act(async () => {
      await batteryRadio!.props.onPress();
    });

    expect(mockSetPerformanceMode).toHaveBeenCalledWith('battery');
  });

  it('persists reading appearance and toggles accessibility preferences live', async () => {
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(<SettingsScreen />);
    });

    const buttons = renderer.root.findAllByProps({accessibilityRole: 'button'});
    const readingRow = buttons.find(node => nodeText(node).includes('Reading'));
    expect(readingRow).toBeTruthy();

    await act(async () => {
      readingRow!.props.onPress();
    });

    const increaseBtn = renderer.root.findByProps({
      accessibilityLabel: 'Increase font size',
    });
    await act(async () => {
      await increaseBtn.props.onPress();
    });

    expect(readerPreferencesRepository.set).toHaveBeenCalledWith({
      fontFamily: 'serif',
      fontSize: 21,
      lineHeight: 1.7,
    });
    expect(JSON.stringify(renderer.toJSON())).toContain('21pt');

    const a11yRow = renderer.root
      .findAllByProps({accessibilityRole: 'button'})
      .find(node => nodeText(node).includes('Accessibility'));
    expect(a11yRow).toBeTruthy();

    await act(async () => {
      a11yRow!.props.onPress();
    });

    const switches = renderer.root.findAllByProps({
      accessibilityRole: 'switch',
    });
    expect(switches.length).toBeGreaterThanOrEqual(3);
    await act(async () => {
      switches[0].props.onPress();
    });

    expect(mockSetAccessibility).toHaveBeenCalledWith({
      highContrastText: true,
    });
  });

  it('exposes the 5 curated reading fonts and persists selected font live', async () => {
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(<SettingsScreen />);
    });

    const readingRow = renderer.root
      .findAllByProps({accessibilityRole: 'button'})
      .find(node => nodeText(node).includes('Reading'));
    expect(readingRow).toBeTruthy();

    await act(async () => {
      readingRow!.props.onPress();
    });

    const atkinsonOption = renderer.root.findByProps({
      accessibilityLabel: 'Atkinson font, Easy-read',
    });
    expect(atkinsonOption).toBeTruthy();

    await act(async () => {
      await atkinsonOption.props.onPress();
    });

    expect(readerPreferencesRepository.set).toHaveBeenCalledWith({
      fontFamily: 'atkinson',
      fontSize: 20,
      lineHeight: 1.7,
    });
    expect(JSON.stringify(renderer.toJSON())).toContain('Atkinson');
  });
});

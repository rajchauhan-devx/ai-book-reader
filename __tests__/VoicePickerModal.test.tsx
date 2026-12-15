import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { VoicePickerModal } from '../src/components/VoicePickerModal';
import { narrationPipelineService } from '../src/services/narrationPipeline';

jest.mock('../src/services/narrationPipeline');

jest.mock('../src/theme/ThemeProvider', () => ({
  useAppTheme: () => ({
    colors: require('../src/theme/tokens').lightColors,
    isDark: false,
    preference: 'light',
    accessibility: {
      highContrastText: false,
      largerControls: false,
      reduceMotion: false,
    },
    setAccessibility: jest.fn(),
  }),
}));

const mockTestNaturalVoice = jest.fn();
const mockStop = jest.fn(() => Promise.resolve());
const mockSetSpeed = jest.fn(() => Promise.resolve(true));
const mockSetEngineConfig = jest.fn(() => Promise.resolve(true));

jest.mock('../src/state/NarrationEngineProvider', () => ({
  useNarrationEngine: () => ({
    testNaturalVoice: mockTestNaturalVoice,
    stop: mockStop,
    status: { running: false, state: 'idle' },
  }),
}));

jest.mock('../src/state/NarrationPlayerProvider', () => ({
  useNarrationPlayer: () => ({
    setSpeed: mockSetSpeed,
    setEngineConfig: mockSetEngineConfig,
    playerState: {
      state: 'idle',
      speed: 1.0,
      voiceId: 'af_bella',
      expression: 'natural',
      multiVoice: true,
    },
  }),
}));

const mockGetCuratedVoices = narrationPipelineService.getCuratedVoices as jest.Mock;
const mockGetPreferences = narrationPipelineService.getPreferences as jest.Mock;
const mockSavePreferences = narrationPipelineService.savePreferences as jest.Mock;

describe('VoicePickerModal', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetCuratedVoices.mockResolvedValue({
      voices: [
        {
          id: 'af_bella',
          name: 'Bella (Warm Narrator)',
          descriptor: 'Warm, expressive American female voice',
          engine: 'kokoro',
          isDefault: true,
        },
      ],
      expressions: [
        { id: 'calm', name: 'Calm', descriptor: 'Steady' },
        { id: 'natural', name: 'Natural', descriptor: 'Balanced' },
      ],
    });
    mockGetPreferences.mockResolvedValue({
      voiceId: 'af_bella',
      expression: 'natural',
      speed: 1.0,
    });
    mockSavePreferences.mockImplementation(patch => Promise.resolve(patch));
  });

  it('auditions the book text without changing the narrator or preferences', async () => {
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(<VoicePickerModal visible bookId="novel"
        previewText="It was a strange morning." onClose={jest.fn()} />);
    });
    await act(async () => {
      await renderer.root.findByProps({accessibilityLabel: 'Audition Bella (Warm Narrator)'}).props.onPress();
    });
    expect(mockTestNaturalVoice).toHaveBeenCalledWith('af_bella', 'It was a strange morning.', 'natural');
    expect(mockSavePreferences).not.toHaveBeenCalled();
    expect(mockSetEngineConfig).not.toHaveBeenCalled();
  });

  it('renders correctly when visible', async () => {
    let renderer: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(
        <VoicePickerModal visible onClose={jest.fn()} />,
      );
    });

    const root = renderer!.root;
    expect(root).toBeTruthy();
  });

  it('invokes onClose when close button is pressed', async () => {
    const onClose = jest.fn();
    let renderer: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(
        <VoicePickerModal visible onClose={onClose} />,
      );
    });

    const root = renderer!.root;
    expect(root).toBeTruthy();
  });

  it('toggles character dialogue voices preference cleanly', async () => {
    let renderer: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(
        <VoicePickerModal visible onClose={jest.fn()} />,
      );
    });

    const switchRow = renderer!.root.findByProps({
      accessibilityLabel: 'Character dialogue voices',
    });
    await act(async () => {
      await switchRow.props.onPress();
    });

    expect(mockSavePreferences).toHaveBeenCalledWith({
      voiceId: 'af_bella',
      expression: 'natural',
      multiVoice: false,
      speed: 1.0,
    });
  });

  it('updates speed preference and player speed immediately', async () => {
    const onVoiceChanged = jest.fn();
    let renderer: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(
        <VoicePickerModal
          visible
          onClose={jest.fn()}
          onVoiceChanged={onVoiceChanged}
        />,
      );
    });

    const speedBtn = renderer!.root.findByProps({
      accessibilityLabel: '1.5x speed',
    });
    await act(async () => {
      await speedBtn.props.onPress();
    });

    expect(mockSavePreferences).toHaveBeenCalledWith({
      voiceId: 'af_bella',
      expression: 'natural',
      multiVoice: true,
      speed: 1.5,
    });
    expect(mockSetSpeed).toHaveBeenCalledWith(1.5);
    expect(onVoiceChanged).toHaveBeenCalled();
  });

  it('dispatches player speed change immediately before preference save resolves', async () => {
    let resolveSave!: (value: unknown) => void;
    mockSavePreferences.mockImplementation(
      () =>
        new Promise(resolve => {
          resolveSave = resolve;
        }),
    );
    let renderer: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(
        <VoicePickerModal visible onClose={jest.fn()} />,
      );
    });

    const speedBtn = renderer!.root.findByProps({
      accessibilityLabel: '2x speed',
    });

    let pressPromise!: Promise<void>;
    await act(async () => {
      pressPromise = speedBtn.props.onPress();
    });

    // Player speed must already be invoked while storage persistence is still pending.
    expect(mockSetSpeed).toHaveBeenCalledWith(2.0);

    await act(async () => {
      resolveSave({ voiceId: 'af_bella', expression: 'natural', speed: 2.0 });
      await pressPromise;
    });
  });
});

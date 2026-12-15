import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { ListenPlayerView } from '../src/components/ListenPlayerView';
import { initialPlayerState } from '../src/services/narrationPlayer';
import type { Book } from '../src/types/library';

jest.mock('../src/theme/ThemeProvider', () => ({
  useAppTheme: () => ({
    colors: require('../src/theme/tokens').darkColors,
    isDark: true,
    preference: 'dark',
  }),
}));

const sampleBook: Book = {
  id: 'book-1',
  title: 'Dune',
  author: 'Frank Herbert',
  progress: 25,
  remaining: '1h left',
  cover: { background: '#243A35', accent: '#D9A64A', mark: 'D' },
};

describe('ListenPlayerView', () => {
  it('renders YouTube Music-style controls, timestamps, artwork info, and 10s skip triggers', async () => {
    const onPlayPause = jest.fn();
    const onSkipBack10s = jest.fn();
    const onSkipForward10s = jest.fn();
    const onPrevChapter = jest.fn();
    const onNextChapter = jest.fn();
    const onSeekMs = jest.fn();
    const onToggleBookmark = jest.fn();
    const onOpenVoicePicker = jest.fn();
    const onOpenChapters = jest.fn();
    const onSetSpeed = jest.fn().mockResolvedValue(true);
    const onSetSleepTimer = jest.fn().mockResolvedValue(true);

    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(
        <ListenPlayerView caption="A test sentence for captions."
          book={sampleBook}
          chapterTitle="Chapter 1: Arrakis"
          activeSentenceIndex={2}
          totalSentences={30}
          positionMs={65000}
          durationMs={300000}
          isCurrentBookPlaying={true}
          isPlaying={true}
          isBuffering={false}
          playerState={{
            ...initialPlayerState,
            state: 'playing',
            bookId: 'book-1',
            chapterId: 'ch-1',
            sentenceIndex: 2,
            totalSentences: 30,
            speed: 1.25,
            voiceId: 'bm_george',
          }}
          isBookmarked={false}
          hasPrevChapter={true}
          hasNextChapter={true}
          onPlayPause={onPlayPause}
          onSkipBack10s={onSkipBack10s}
          onSkipForward10s={onSkipForward10s}
          onPrevChapter={onPrevChapter}
          onNextChapter={onNextChapter}
          onSeekMs={onSeekMs}
          onToggleBookmark={onToggleBookmark}
          onOpenVoicePicker={onOpenVoicePicker}
          onOpenChapters={onOpenChapters}
          onSetSpeed={onSetSpeed}
          onSetSleepTimer={onSetSleepTimer}
        />,
      );
    });

    const json = JSON.stringify(renderer.toJSON());
    expect(json).toContain('Chapter 1: Arrakis');
    expect(json).toContain('Dune');
    expect(json).toContain('Frank Herbert');
    expect(json).toContain('1:05');
    expect(json).toContain('3:08 left');
    expect(json).toContain('Playback position 1:05, 3:08 left');
    expect(json).toContain('A test sentence for captions.');
    expect(json).toContain('Sentence 3 of 30');
    expect(json).toContain('1.25');
    expect(json).toContain('George');

    const back10 = renderer.root.findByProps({
      accessibilityLabel: 'Skip backward 10 seconds',
    });
    const fwd10 = renderer.root.findByProps({
      accessibilityLabel: 'Skip forward 10 seconds',
    });
    const pauseBtn = renderer.root.findByProps({
      accessibilityLabel: 'Pause narration',
    });
    const nextChap = renderer.root.findByProps({
      accessibilityLabel: 'Next chapter',
    });
    const prevChap = renderer.root.findByProps({
      accessibilityLabel: 'Previous chapter',
    });

    act(() => {
      back10.props.onPress();
      fwd10.props.onPress();
      pauseBtn.props.onPress();
      nextChap.props.onPress();
      prevChap.props.onPress();
    });

    expect(onSkipBack10s).toHaveBeenCalledTimes(1);
    expect(onSkipForward10s).toHaveBeenCalledTimes(1);
    expect(onPlayPause).toHaveBeenCalledTimes(1);
    expect(onNextChapter).toHaveBeenCalledTimes(1);
    expect(onPrevChapter).toHaveBeenCalledTimes(1);

    // Scrubber tap/drag test
    const scrubber = renderer.root.findByProps({
      accessibilityRole: 'adjustable',
    });
    const mockTouchEvent = {
      nativeEvent: { locationX: 100 },
      touchHistory: {
        touchBank: [],
        numberActiveTouches: 0,
        indexOfSingleActiveTouch: 0,
        mostRecentTimeStamp: 0,
      },
    };
    act(() => {
      scrubber.props.onLayout({ nativeEvent: { layout: { width: 200 } } });
      scrubber.props.onResponderGrant(mockTouchEvent);
      scrubber.props.onResponderRelease(mockTouchEvent);
    });
    expect(onSeekMs).toHaveBeenCalledWith(150000);
  });

  it('shows short intro and skip-to-story controls when book intro is available or playing', async () => {
    const onListenShortIntro = jest.fn();
    const onSkipIntroToStory = jest.fn();

    const introPlan = {
      bookId: 'book-1',
      hasIntro: true,
      storyStartChapterIndex: 2,
      storyStartChapterId: 'ch-3',
      storyStartChapterTitle: 'Chapter 1',
      storyStartSentenceIndex: 0,
      skippedFrontMatterTitles: ['Copyright'],
      writtenIntroTitles: ['Preface'],
      hasWrittenIntro: true,
      shortIntroText: 'Condensed intro preview.',
      estimatedDurationSec: 35,
      sourceWordCount: 300,
      shortWordCount: 3,
      introSections: [],
    };

    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(
        <ListenPlayerView
          book={sampleBook}
          chapterTitle="Preface"
          activeSentenceIndex={0}
          totalSentences={5}
          positionMs={0}
          durationMs={30000}
          isCurrentBookPlaying={false}
          isPlaying={false}
          isBuffering={false}
          playerState={initialPlayerState}
          isBookmarked={false}
          hasPrevChapter={false}
          hasNextChapter={true}
          introPlan={introPlan}
          isAtIntroSection={true}
          onPlayPause={jest.fn()}
          onSkipBack10s={jest.fn()}
          onSkipForward10s={jest.fn()}
          onPrevChapter={jest.fn()}
          onNextChapter={jest.fn()}
          onSeekMs={jest.fn()}
          onToggleBookmark={jest.fn()}
          onOpenVoicePicker={jest.fn()}
          onOpenChapters={jest.fn()}
          onSetSpeed={jest.fn().mockResolvedValue(true)}
          onSetSleepTimer={jest.fn().mockResolvedValue(true)}
          onListenShortIntro={onListenShortIntro}
          onSkipIntroToStory={onSkipIntroToStory}
        />,
      );
    });

    const shortBtn = renderer.root.findByProps({ accessibilityLabel: 'Listen intro in short' });
    const skipBtn = renderer.root.findByProps({ accessibilityLabel: 'Skip intro to story' });
    act(() => {
      shortBtn.props.onPress();
      skipBtn.props.onPress();
    });
    expect(onListenShortIntro).toHaveBeenCalledTimes(1);
    expect(onSkipIntroToStory).toHaveBeenCalledTimes(1);

    await act(async () => {
      renderer.update(
        <ListenPlayerView
          book={sampleBook}
          chapterTitle="Short Intro"
          activeSentenceIndex={1}
          totalSentences={4}
          positionMs={12000}
          durationMs={35000}
          isCurrentBookPlaying={true}
          isPlaying={true}
          isBuffering={false}
          playerState={{
            ...initialPlayerState,
            state: 'playing',
            bookId: 'book-1',
            chapterId: '__short_intro__',
            isShortIntro: true,
          }}
          isBookmarked={false}
          hasPrevChapter={false}
          hasNextChapter={true}
          introPlan={introPlan}
          isAtIntroSection={false}
          onPlayPause={jest.fn()}
          onSkipBack10s={jest.fn()}
          onSkipForward10s={jest.fn()}
          onPrevChapter={jest.fn()}
          onNextChapter={jest.fn()}
          onSeekMs={jest.fn()}
          onToggleBookmark={jest.fn()}
          onOpenVoicePicker={jest.fn()}
          onOpenChapters={jest.fn()}
          onSetSpeed={jest.fn().mockResolvedValue(true)}
          onSetSleepTimer={jest.fn().mockResolvedValue(true)}
          onSkipIntroToStory={onSkipIntroToStory}
        />,
      );
    });

    const skipActiveBtn = renderer.root.findByProps({
      accessibilityLabel: 'Skip short intro and start story',
    });
    act(() => {
      skipActiveBtn.props.onPress();
    });
    expect(onSkipIntroToStory).toHaveBeenCalledTimes(2);
  });
});

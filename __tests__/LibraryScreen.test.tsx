import React from 'react';
import { FlatList } from 'react-native';
import TestRenderer, { act } from 'react-test-renderer';
import { LibraryScreen } from '../src/screens/LibraryScreen';
import { BookCard } from '../src/components/BookCard';
import type { Book } from '../src/types/library';

const mockNavigate = jest.fn();

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  default: () => ({ width: 390, height: 844, scale: 3, fontScale: 1 }),
}));

jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ navigate: mockNavigate }),
  useFocusEffect: () => undefined,
}));

jest.mock('../src/theme/ThemeProvider', () => ({
  useAppTheme: () => ({
    colors: require('../src/theme/tokens').lightColors,
    isDark: false,
    preference: 'light',
  }),
}));

jest.mock('../src/components/Screen', () => ({
  Screen: ({ children }: { children: React.ReactNode }) => children,
}));

const mockSampleBooks: Book[] = [1, 2, 3, 4].map(n => ({
  id: `book-${n}`,
  title: `Book ${n}`,
  author: `Author ${n}`,
  genre: 'Fiction',
  progress: n * 10,
  remaining: `${n * 10}% complete`,
  parserVersion: 'pdf-1',
  cover: { background: '#243A35', accent: '#D9A64A', mark: `B${n}` },
}));

jest.mock('../src/state/LibraryProvider', () => ({
  useLibrary: () => ({
    books: mockSampleBooks,
    categories: ['Default', 'Fiction'],
    addCategory: jest.fn(),
    deleteCategory: jest.fn(),
    loading: false,
    error: null,
    refresh: jest.fn(),
    removeBook: jest.fn(),
  }),
}));

describe('LibraryScreen grid layout', () => {
  it('renders three books per row on phone widths and switches to single column list view', async () => {
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(<LibraryScreen />);
    });

    const gridList = renderer.root.findByType(FlatList);
    expect(gridList.props.numColumns).toBe(3);

    const cards = renderer.root.findAllByType(BookCard);
    expect(cards.length).toBeGreaterThanOrEqual(3);
    expect(cards[0].props.width).toBeGreaterThan(80);
    expect(cards[0].props.width).toBeLessThan(150);
    expect(cards[0].props.onLongPress).toBeUndefined();
    expect(cards[0].props.onMenu).toBeUndefined();
    expect(
      renderer.root.findAll(
        node =>
          typeof node.props.accessibilityLabel === 'string' &&
          node.props.accessibilityLabel.startsWith('More options for '),
      ),
    ).toHaveLength(0);

    const listToggle = renderer.root.findByProps({ accessibilityLabel: 'Show list view' });
    await act(async () => {
      listToggle.props.onPress();
    });

    const singleList = renderer.root.findByType(FlatList);
    expect(singleList.props.numColumns).toBe(1);
    const listCards = renderer.root.findAllByType(BookCard);
    expect(listCards[0].props.onLongPress).toBeUndefined();
    expect(listCards[0].props.onMenu).toBeUndefined();
    await act(async () => { renderer.unmount(); });
  });

  it('renders quick category filter chips and scanning progress badge on BookCard', async () => {
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(<LibraryScreen />);
    });

    const fictionChip = renderer.root.findAll(
      node =>
        node.props.accessibilityRole === 'button' &&
        typeof node.props.onPress === 'function' &&
        node.findAllByType('Text' as any).some(t => t.props.children === 'Fiction'),
    )[0];
    expect(fictionChip).toBeDefined();

    await act(async () => {
      fictionChip.props.onPress();
    });
    expect(fictionChip.props.accessibilityState).toEqual({ selected: true });

    let cardTree!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      cardTree = TestRenderer.create(
        <BookCard
          book={{
            ...mockSampleBooks[0],
            importState: 'parsing',
            preparationProgress: 48,
          }}
          width={110}
          onPress={jest.fn()}
        />,
      );
    });
    const cardTexts = cardTree.root
      .findAllByType('Text' as any)
      .map(t => (Array.isArray(t.props.children) ? t.props.children.join('') : String(t.props.children ?? '')));
    expect(cardTexts).toContain('Scanning 48%');
    await act(async () => {
      cardTree.unmount();
      renderer.unmount();
    });
  });
});

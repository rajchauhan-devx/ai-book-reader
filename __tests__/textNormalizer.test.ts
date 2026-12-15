import {
  integerToWords,
  normalizeKokoroNarrationText,
  normalizeNarrationText,
} from '../src/services/textNormalizer';

describe('integerToWords', () => {
  it('converts single digits correctly', () => {
    expect(integerToWords(0)).toBe('zero');
    expect(integerToWords(5)).toBe('five');
    expect(integerToWords(9)).toBe('nine');
  });

  it('converts teens and tens correctly', () => {
    expect(integerToWords(11)).toBe('eleven');
    expect(integerToWords(15)).toBe('fifteen');
    expect(integerToWords(20)).toBe('twenty');
    expect(integerToWords(42)).toBe('forty-two');
    expect(integerToWords(99)).toBe('ninety-nine');
  });

  it('converts hundreds, thousands, and millions correctly', () => {
    expect(integerToWords(100)).toBe('one hundred');
    expect(integerToWords(350)).toBe('three hundred fifty');
    expect(integerToWords(1000)).toBe('one thousand');
    expect(integerToWords(2024)).toBe('two thousand twenty-four');
    expect(integerToWords(1000000)).toBe('one million');
  });
});

describe('normalizeNarrationText', () => {
  it('handles empty or blank input', () => {
    expect(normalizeNarrationText('')).toBe('');
    expect(normalizeNarrationText('   ')).toBe('');
  });

  it('expands titles and abbreviations', () => {
    expect(normalizeNarrationText('Mr. Darcy met Dr. Watson at St. Paul.')).toBe(
      'Mister Darcy met Doctor Watson at Saint Paul.',
    );
    expect(normalizeNarrationText('See ch. 4, p. 12, etc.')).toBe(
      'See chapter four, page twelve, etcetera.',
    );
  });

  it('expands currencies and percentages', () => {
    expect(normalizeNarrationText('The book costs $25.')).toBe(
      'The book costs twenty-five dollars.',
    );
    expect(normalizeNarrationText('Over 50% of people agreed.')).toBe(
      'Over fifty percent of people agreed.',
    );
  });

  it('expands 4-digit years appropriately', () => {
    expect(normalizeNarrationText('In 1984, the story began.')).toBe(
      'In nineteen eighty-four, the story began.',
    );
    expect(normalizeNarrationText('By 2026, technology advanced.')).toBe(
      'By twenty twenty-six, technology advanced.',
    );
  });

  it('converts symbols and pauses cleanly for standard vs Kokoro narration', () => {
    expect(normalizeNarrationText('Apples & oranges—both are good...')).toBe(
      'Apples and oranges, both are good,',
    );
    expect(normalizeKokoroNarrationText('Apples & oranges—both are good...')).toBe(
      'Apples and oranges — both are good…',
    );
  });

  it('expands clock times, comma numbers, decimal percentages, and Roman numerals', () => {
    expect(
      normalizeKokoroNarrationText('By 7:30 p.m., Chapter IV cost $1,250 at 50.5%.'),
    ).toBe(
      'By seven thirty P M, Chapter four cost one thousand two hundred fifty dollars at fifty point five percent.',
    );
  });

  it('expands ordinals', () => {
    expect(normalizeNarrationText('He finished in 1st place on his 2nd attempt.')).toBe(
      'He finished in first place on his second attempt.',
    );
  });

  it('de-hyphenates line wraps, removes soft hyphens, and repairs ligature dropouts', () => {
    expect(
      normalizeNarrationText('The in-\nformation was con-\r\nfidential in the of fice.')
    ).toBe('The information was confidential in the office.');

    expect(
      normalizeNarrationText('A dif\u00ADferent af fair was fil ed.')
    ).toBe('A different affair was filled.');

    expect(
      normalizeNarrationText('A beau\u200Bti\uFEFFful fl ow of words.')
    ).toBe('A beautiful flow of words.');
  });

  it('restores missing double-l words and contractions', () => {
    expect(
      normalizeNarrationText('He was going to cal Jason out. “We\'l arrive in 5 minutes!”')
    ).toBe('He was going to call Jason out. “We\'ll arrive in five minutes!”');

    expect(
      normalizeNarrationText('They\'l stil be waiting by the smal wal.')
    ).toBe('They\'ll still be waiting by the small wall.');
  });

  it('expands Unicode typographic ligatures into clean ASCII letters', () => {
    expect(
      normalizeNarrationText('The \uFB01rst \uFB02ight o\uFB00ered an o\uFB03ce wa\uFB04e.')
    ).toBe('The first flight offered an office waffle.');
  });
});

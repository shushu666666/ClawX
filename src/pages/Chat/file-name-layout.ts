interface SplitFileNameLinesInput {
  text: string;
  firstLineWidth: number;
  secondLineWidth: number;
  measureWidth: (value: string) => number;
}

export interface SplitFileNameLinesResult {
  firstLine: string;
  secondLine: string;
  truncated: boolean;
}

function fitCharacters(
  characters: string[],
  maxWidth: number,
  measureWidth: (value: string) => number,
  minCharacters: number,
): number {
  if (characters.length === 0) {
    return 0;
  }

  if (maxWidth <= 0) {
    return Math.min(characters.length, minCharacters);
  }

  let low = 0;
  let high = characters.length;

  while (low < high) {
    const middle = Math.floor((low + high + 1) / 2);
    const width = measureWidth(characters.slice(0, middle).join(''));
    if (width <= maxWidth) {
      low = middle;
    } else {
      high = middle - 1;
    }
  }

  return Math.min(characters.length, Math.max(low, minCharacters));
}

export function splitFileNameLines({
  text,
  firstLineWidth,
  secondLineWidth,
  measureWidth,
}: SplitFileNameLinesInput): SplitFileNameLinesResult {
  const characters = Array.from(text);
  if (characters.length === 0) {
    return {
      firstLine: '',
      secondLine: '',
      truncated: false,
    };
  }

  const firstLineCount = fitCharacters(
    characters,
    Math.max(0, firstLineWidth),
    measureWidth,
    1,
  );
  const firstLine = characters.slice(0, firstLineCount).join('');

  if (firstLineCount >= characters.length) {
    return {
      firstLine,
      secondLine: '',
      truncated: false,
    };
  }

  const remainingCharacters = characters.slice(firstLineCount);
  const secondLineCount = fitCharacters(
    remainingCharacters,
    Math.max(0, secondLineWidth),
    measureWidth,
    0,
  );

  return {
    firstLine,
    secondLine: remainingCharacters.slice(0, secondLineCount).join(''),
    truncated: secondLineCount < remainingCharacters.length,
  };
}

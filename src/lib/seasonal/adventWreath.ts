export interface AdventSeasonBounds {
  /** First Sunday of Advent at 00:00:00 local time (inclusive start) */
  start: Date;
  /** December 26 at 00:00:00 local time (inclusive end day) */
  end: Date;
  /** The four Sundays of Advent in chronological order [1st, 2nd, 3rd, 4th] */
  sundays: [Date, Date, Date, Date];
}

export interface AdventWreathState {
  /** True strictly from the 1st Sunday of Advent through December 26 (inclusive) */
  isVisible: boolean;
  /** Number of automatically lit candles (0 outside season, 1–4 during season) */
  litCandles: number;
  /** Festive heading matching adventskranz.html */
  title: string;
  /** Festive status message matching adventskranz.html */
  message: string;
  /** Snowfall defaults to active on Christmas Eve and Christmas Days (Dec 24–26) */
  defaultSnow: boolean;
  /** Local YYYY-MM-DD key used to reset manual candle overrides at day rollover */
  dayKey: string;
  /** All four Sundays of Advent for the evaluated year */
  sundays: [Date, Date, Date, Date];
}

const ADVENT_SUNDAY_MESSAGES = [
  'Advent, Advent, ein Lichtlein brennt …',
  'Erst eins, dann zwei – zwei Kerzen leuchten.',
  'Drei Lichtlein brennen – bald ist Heiligabend.',
  'Erst eins, dann zwei, dann drei, dann vier – bald steht das Christkind vor der Tür!',
] as const;

export const FIFTH_CANDLE_REVEALED_MESSAGE =
  '„Und wenn das fünfte Lichtlein brennt, dann hast du Weihnachten verpennt!“';

export const FIFTH_CANDLE_HIDDEN_MESSAGE =
  'Die fünfte Kerze ist wieder versteckt.';

function toLocalDateOnly(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function formatDayKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Computes the four Sundays of Advent for a given calendar year.
 *
 * Reference point: December 24 (Christmas Eve).
 * The 4th Sunday of Advent is the final Sunday on or before December 24
 * (if December 24 itself is a Sunday, both days coincide).
 * Counting back four Sundays (21, 14, 7, and 0 days prior to the 4th Sunday)
 * yields the 1st through 4th Sundays of Advent.
 */
export function getAdventSundays(year: number): [Date, Date, Date, Date] {
  const christmasEve = new Date(year, 11, 24);
  const fourthAdventDay = 24 - christmasEve.getDay();
  return [
    new Date(year, 11, fourthAdventDay - 21),
    new Date(year, 11, fourthAdventDay - 14),
    new Date(year, 11, fourthAdventDay - 7),
    new Date(year, 11, fourthAdventDay),
  ];
}

/**
 * Returns the inclusive Advent visibility window for the given year:
 * from the 1st Sunday of Advent through December 26.
 */
export function getAdventSeasonBounds(year: number): AdventSeasonBounds {
  const sundays = getAdventSundays(year);
  return {
    start: sundays[0],
    end: new Date(year, 11, 26),
    sundays,
  };
}

/**
 * Returns true if the given local date falls within the Advent display window
 * (1st Sunday of Advent through December 26, inclusive).
 */
export function isWithinAdventSeason(date: Date = new Date()): boolean {
  const localDay = toLocalDateOnly(date);
  const { start, end } = getAdventSeasonBounds(localDay.getFullYear());
  return (
    localDay.getTime() >= start.getTime() &&
    localDay.getTime() <= end.getTime()
  );
}

/**
 * Resolves the Advent wreath visibility, lit candle count, title, message, and
 * default snowfall state for a given local date.
 */
export function getAdventWreathState(
  date: Date = new Date()
): AdventWreathState {
  const localDay = toLocalDateOnly(date);
  const year = localDay.getFullYear();
  const month = localDay.getMonth();
  const day = localDay.getDate();
  const { start, end, sundays } = getAdventSeasonBounds(year);
  const dayKey = formatDayKey(localDay);

  if (
    localDay.getTime() < start.getTime() ||
    localDay.getTime() > end.getTime()
  ) {
    return {
      isVisible: false,
      litCandles: 0,
      title: '',
      message: '',
      defaultSnow: false,
      dayKey,
      sundays,
    };
  }

  if (month === 11 && day >= 24) {
    return {
      isVisible: true,
      litCandles: 4,
      title: day === 24 ? 'Frohen Heiligabend!' : 'Frohe Weihnachten!',
      message: 'Alle vier Kerzen brennen.',
      defaultSnow: true,
      dayKey,
      sundays,
    };
  }

  const litCount = sundays.filter(
    (sunday) => localDay.getTime() >= sunday.getTime()
  ).length;
  const litCandles = Math.max(1, Math.min(4, litCount));

  return {
    isVisible: true,
    litCandles,
    title: `${litCandles}. Advent`,
    message: ADVENT_SUNDAY_MESSAGES[litCandles - 1],
    defaultSnow: false,
    dayKey,
    sundays,
  };
}

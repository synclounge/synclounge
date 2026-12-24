const isExpression = (value) => typeof value === 'string' && value.trim().length > 0;

const isRandom = (expression) => /(?:^|,)\s*(?:[\w.]+\.)?random\s*(?=[:,]|$)/i
  .test(expression);

const mediaTypes = { movie: '1', show: '2' };

const parseSortGroup = (group, mediaContext) => {
  if (!Array.isArray(group)) return [];

  const sorts = new Map();
  group.filter((entry) => [mediaContext, mediaTypes[mediaContext]].includes(String(entry?.type)))
    .flatMap((entry) => (Array.isArray(entry.Sort) ? entry.Sort : []))
    .forEach((entry) => {
      const {
        key, title, descKey, defaultDirection,
      } = entry || {};
      if (!isExpression(key) || !isExpression(title) || isRandom(key) || sorts.has(key)) return;

      const reverse = isExpression(descKey) && descKey !== key && !isRandom(descKey)
        ? descKey
        : null;
      sorts.set(key, {
        key,
        title,
        descKey: reverse,
        defaultDescending: Boolean(reverse && defaultDirection === 'desc'),
      });
    });
  return [...sorts.values()];
};

export const getPlexLibrarySorts = (container, mediaContext) => [
  container?.Meta?.Type, container?.Type, container?.Directory,
].map((group) => parseSortGroup(group, mediaContext)).find((sorts) => sorts.length) ?? [];

export const movieSortColumns = [
  {
    text: 'Title',
    value: 'title',
    sortKeys: ['titleSort', 'movie.titleSort', 'title', 'movie.title'],
  },
  { text: 'Year', value: 'year', sortKeys: ['year', 'movie.year'] },
  { text: 'Duration', value: 'duration', sortKeys: ['duration', 'movie.duration'] },
  { text: 'Progress', value: 'viewOffset', sortKeys: ['viewOffset', 'movie.viewOffset'] },
];

export const showSortColumns = [
  {
    text: 'Title',
    value: 'title',
    sortKeys: ['titleSort', 'show.titleSort', 'title', 'show.title'],
  },
  { text: 'Year', value: 'year', sortKeys: ['year', 'show.year'] },
  {
    text: 'Unplayed',
    value: 'viewedLeafCount',
    sortKeys: ['unviewedLeafCount', 'show.unviewedLeafCount'],
    fallbackKey: 'unviewedLeafCount',
  },
];

export const matchesLibrarySortColumn = (key, { sortKeys }) => (
  key != null && sortKeys.includes(key.split(/[,:]/, 1)[0].trim())
);

export const findLibrarySortForColumn = (sorts, column) => (
  column.sortKeys.map((key) => sorts.find((sort) => sort.key === key)).find(Boolean)
    ?? sorts.find(({ key }) => matchesLibrarySortColumn(key, column))
);

export const withLibrarySortFallbacks = (nativeSorts, columns) => [
  ...nativeSorts,
  ...columns
    .filter((column) => !nativeSorts.some(({ key }) => matchesLibrarySortColumn(key, column)))
    .map(({ text, value, fallbackKey = value }) => ({
      key: fallbackKey,
      title: text,
      descKey: `${fallbackKey}:desc`,
      defaultDescending: false,
    })),
];

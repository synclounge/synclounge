const isExpression = (value) => typeof value === 'string' && value.trim().length > 0;

const isRandom = (expression) => /(?:^|,)\s*(?:[\w.]+\.)?random\s*(?=[:,]|$)/i
  .test(expression);

const parseMovieSortGroup = (group) => {
  if (!Array.isArray(group)) return [];

  const sorts = new Map();
  group.filter((entry) => ['1', 'movie'].includes(String(entry?.type)))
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

export const getPlexMovieSorts = (container) => [
  container?.Meta?.Type, container?.Type, container?.Directory,
].map(parseMovieSortGroup).find((sorts) => sorts.length) ?? [];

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

export const withMovieSortFallbacks = (nativeSorts) => [
  ...nativeSorts,
  ...movieSortColumns
    .filter(({ sortKeys }) => !nativeSorts.some(({ key }) => sortKeys.includes(key)))
    .map(({ text, value }) => ({
      key: value,
      title: text,
      descKey: `${value}:desc`,
      defaultDescending: false,
    })),
];

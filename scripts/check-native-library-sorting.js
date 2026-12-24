/* eslint-env node */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const Vue = require('vue');
const Vuex = require('vuex');
const Vuetify = require('vuetify');
// Vue CLI supplies Babel for loading the production modules in Node.
// eslint-disable-next-line import/no-extraneous-dependencies
const { transformSync } = require('@babel/core');
const { compileTemplate, parse } = require('vue/compiler-sfc');

Vue.use(Vuex);

function load(relativePath) {
  const filename = path.resolve(__dirname, '../src', relativePath);
  const source = fs.readFileSync(filename, 'utf8');
  const sfc = filename.endsWith('.vue') ? parse({ source, filename }) : null;
  const { code } = transformSync(sfc?.script.content ?? source, {
    babelrc: false,
    configFile: false,
    plugins: ['@babel/plugin-transform-modules-commonjs'],
  });
  const module = { exports: {} };
  const testRequire = (request) => {
    if (request.startsWith('@/')) return load(`${request.slice(2)}.js`);
    if (request.startsWith('.')) {
      return load(path.join(path.dirname(relativePath), `${request}.js`));
    }
    // eslint-disable-next-line import/no-dynamic-require, global-require
    return require(request);
  };
  vm.compileFunction(code, ['exports', 'require'], { filename })(module.exports, testRequire);
  if (sfc) {
    const compiled = compileTemplate({ source: sfc.template.content, filename, prettify: false });
    assert.deepStrictEqual(compiled.errors, []);
    const renderFunctions = vm.compileFunction(
      `${compiled.code}\nreturn { render, staticRenderFns };`,
    );
    Object.assign(module.exports.default, renderFunctions());
  }
  return module.exports;
}

const { getPlexLibrarySorts } = load('utils/plexlibrarysort.js');
const libraryActions = load('store/modules/plexservers/actions.js').default;
const libraryView = load('views/PlexLibrary.vue').default;
const thumbnail = load('components/PlexThumbnail.vue').default;
const router = load('router/index.js').default;
const title = {
  key: 'titleSort', title: 'Name', descKey: 'titleSort:desc', defaultDirection: 'asc',
};
const compound = {
  key: 'movie.customScore:nullsLast,titleSort',
  title: 'Synthetic weighted score',
  descKey: 'movie.customScore:desc:nullsLast,titleSort',
  defaultDirection: 'desc',
};
const forwardOnly = { key: 'newMovieField', title: 'One way', defaultDirection: 'asc' };
const random = { key: 'movie.random', title: 'Synthetic shuffle', descKey: 'random:desc' };
const invalid = [{ key: '' }, null, { key: 'novelty', title: [] }, { key: 'noLabel' }];
const typed = (Sort) => [{ type: '1', Sort }];
const primary = (sorts) => ({ Meta: { Type: typed(sorts) } });
const showTitle = { ...title, key: 'show.titleSort', descKey: 'show.titleSort:desc' };
const showYear = {
  key: 'year', title: 'Year', descKey: 'year:desc', defaultDirection: 'desc',
};
const unwatched = {
  key: 'unviewedLeafCount',
  title: 'Unwatched',
  descKey: 'unviewedLeafCount:desc',
  defaultDirection: 'desc',
};
const lastEpisode = {
  key: 'episode.addedAt,show.titleSort',
  title: 'Last Episode Date Added',
  descKey: 'episode.addedAt:desc,show.titleSort',
  defaultDirection: 'desc',
};
const showSorts = [showTitle, showYear, unwatched, lastEpisode];
const showPage = (sorts = showSorts) => ({
  Meta: { Type: [...typed([compound]), { type: 'show', Sort: sorts }] },
});
const item = (number, type = 'movie') => ({
  ratingKey: `fixture-${number}`, title: `Synthetic item ${number}`, type,
});
const tick = () => new Promise((resolve) => { setImmediate(resolve); });

function deferred() {
  let resolve;
  const promise = new Promise((complete) => { resolve = complete; });
  return { promise, resolve };
}

function createBrowser(respond, sectionId = 'movies', controller = false) {
  const requests = [];
  const destinations = [];
  const libraries = {
    movies: { title: 'Synthetic movies', type: 'movie', size: 57 },
    empty: { title: 'Synthetic empty library', type: 'movie', size: 0 },
    other: { title: 'Synthetic other movies', type: 'movie', size: 2 },
    videos: {
      title: 'Synthetic personal videos', type: 'movie', scanner: 'Plex Video Files', size: 2,
    },
    shows: { title: 'Synthetic shows', type: 'show', size: 2 },
    'other-shows': { title: 'Synthetic other shows', type: 'show', size: 2 },
  };
  const store = new Vuex.Store({
    state: { list: true },
    getters: { IS_LIBRARY_LIST_VIEW: (state) => state.list },
    mutations: {
      TOGGLE_LIBRARY_LIST_VIEW: (state) => { state.list = !state.list; },
      SET_ACTIVE_METADATA: () => {},
    },
    modules: {
      plexservers: {
        namespaced: true,
        getters: {
          GET_PLEX_SERVER: () => () => ({ libraries }),
          GET_SERVER_LIBRARY_SIZE: () => (params) => libraries[params.sectionId].size,
        },
        actions: {
          ...libraryActions,
          FETCH_AND_SET_RANDOM_BACKGROUND_IMAGE: () => {},
          FETCH_PLEX_SERVER: async (context, request) => {
            requests.push(request);
            return { MediaContainer: await respond(request) };
          },
        },
      },
    },
  });
  const view = new Vue({
    ...libraryView,
    components: { PlexThumbnail: thumbnail },
    store,
    propsData: { machineIdentifier: 'fixture-server', sectionId },
    beforeCreate() {
      this.$vuetify = { breakpoint: Vue.observable({ mobile: false }) };
      Object.defineProperties(this, {
        $route: {
          value: router.resolve({
            name: 'PlexLibrary',
            params: {
              machineIdentifier: 'fixture-server',
              sectionId,
              room: 'fixture-room',
              server: 'socket.example.test',
            },
            query: controller ? { controller: '1' } : {},
          }).route,
        },
        $router: { value: { push: (target) => destinations.push(router.resolve(target).route) } },
      });
    },
  });
  return {
    view, requests, store, destinations,
  };
}

function findNode(nodes, match) {
  return nodes.reduce((found, node) => (
    found || (match(node) ? node : findNode(node.children ?? [], match))
  ), undefined);
}

function renderControls(view) {
  // Render slots without a DOM. Invoke the production input and header handlers.
  const tree = [view._render()]; // eslint-disable-line no-underscore-dangle
  const table = findNode(tree, ({ tag }) => tag === 'v-data-table');
  const picker = findNode(tree, ({ tag }) => tag === 'v-select');
  assert.strictEqual(table.data.attrs['disable-sort'], true);
  assert.strictEqual(table.data.attrs['disable-pagination'], true);
  const headers = table.data.scopedSlots.header({});
  const titleHeader = findNode(headers, ({ tag }) => tag === 'th');
  const button = findNode([titleHeader], ({ tag }) => tag === 'button');
  return {
    picker, titleHeader, button, headers,
  };
}

function pickLibrarySort(view, key) {
  const { picker } = renderControls(view);
  picker.data.on.input(picker.data.attrs.items.find((option) => option.key === key));
}

function libraryHeader(view, columnIndex) {
  const { headers } = renderControls(view);
  return findNode(headers, ({ tag }) => tag === 'tr').children[columnIndex];
}

function clickLibraryHeader(view, columnIndex) {
  findNode([libraryHeader(view, columnIndex)], ({ tag }) => tag === 'button').data.on.click();
}

function checkDescriptors() {
  const movieSorts = (container) => getPlexLibrarySorts(container, 'movie');
  const expected = [
    {
      key: title.key, title: title.title, descKey: title.descKey, defaultDescending: false,
    },
    {
      key: compound.key,
      title: compound.title,
      descKey: compound.descKey,
      defaultDescending: true,
    },
    {
      key: forwardOnly.key, title: forwardOnly.title, descKey: null, defaultDescending: false,
    },
  ];
  const descriptors = [title, compound, forwardOnly, random, ...invalid, title];
  assert.deepStrictEqual(movieSorts(primary(descriptors)), expected);
  assert.deepStrictEqual(movieSorts({ Type: typed(descriptors) }), expected);
  assert.deepStrictEqual(movieSorts({ Directory: typed(descriptors) }), expected);
  assert.deepStrictEqual(movieSorts({
    ...primary([null, random]), Type: [{ type: 'show', Sort: descriptors }],
  }), []);
  assert.deepStrictEqual(movieSorts({ Type: { Sort: descriptors } }), []);
  assert.deepStrictEqual(movieSorts(undefined), []);
  const tv = getPlexLibrarySorts({
    Meta: { Type: [...typed([title]), { type: 'episode', Sort: [forwardOnly] }] },
    Type: [{ type: 2, Sort: [lastEpisode, random] }],
    Directory: [{ type: 'show', Sort: [unwatched] }],
  }, 'show');
  assert.deepStrictEqual(tv, [{
    key: lastEpisode.key,
    title: lastEpisode.title,
    descKey: lastEpisode.descKey,
    defaultDescending: true,
  }]);
  assert.strictEqual(getPlexLibrarySorts({
    Directory: [{ type: '2', Sort: [unwatched] }],
  }, 'show')[0].key, unwatched.key);
}

async function checkPrimaryAndControls() {
  const movies = Array.from({ length: 57 }, (unused, index) => item(index));
  const { view, requests, store } = createBrowser(({ path: route, params }) => {
    assert.strictEqual(route, '/library/sections/movies/all');
    const start = params['X-Plex-Container-Start'];
    const sorted = params.sort?.includes(':desc') ? [...movies].reverse() : movies;
    const Metadata = sorted.slice(start, start + 20);
    return {
      ...primary([title, random, compound, forwardOnly]),
      Metadata,
      offset: String(start),
      size: Metadata.length,
      totalSize: '57',
    };
  });
  await tick();
  assert.strictEqual(view.contents.length, 20);
  assert.strictEqual(view.showLoadSentinel, true);
  assert.strictEqual(requests.length, 1);
  assert.strictEqual(requests[0].params.sort, undefined);
  assert.deepStrictEqual(view.librarySortOptions.map(({ key }) => key), [
    title.key, compound.key, forwardOnly.key, 'year', 'duration', 'viewOffset',
  ]);
  assert.strictEqual(renderControls(view).picker.data.attrs.value.key, '');
  pickLibrarySort(view, compound.key);
  await tick();
  assert.strictEqual(view.contents[0].ratingKey, 'fixture-56');
  assert.strictEqual(requests[1].params['X-Plex-Container-Start'], 0);
  assert.strictEqual(requests[1].params.sort, compound.descKey);
  await view.onIntersect([], null, true);
  await view.onIntersect([], null, true);
  assert.deepStrictEqual(requests.slice(1).map(({ params }) => [
    params['X-Plex-Container-Start'], params.sort,
  ]), [[0, compound.descKey], [20, compound.descKey], [40, compound.descKey]]);
  const expectedMovies = [...movies].reverse().map((movie) => ({
    ...movie, machineIdentifier: 'fixture-server', librarySectionID: undefined,
  }));
  assert.deepStrictEqual(view.contents.map((movie) => ({ ...movie })), expectedMovies);
  assert.strictEqual(view.showLoadSentinel, false);
  store.commit('TOGGLE_LIBRARY_LIST_VIEW');
  await tick();
  assert.strictEqual(requests.length, 4);
  assert.strictEqual(view.libraryOffset, 57);
  assert.strictEqual(view.contents.length, 57);
  assert.strictEqual(view.librarySortParam, compound.descKey);
  store.commit('TOGGLE_LIBRARY_LIST_VIEW');
  await tick();
  assert.strictEqual(requests.length, 4);

  renderControls(view).button.data.on.click();
  await tick();
  let controls = renderControls(view);
  assert.strictEqual(controls.picker.data.attrs.value.key, title.key);
  assert.strictEqual(controls.titleHeader.data.attrs['aria-sort'], 'ascending');
  controls.button.data.on.click();
  await tick();
  controls = renderControls(view);
  assert.strictEqual(controls.titleHeader.data.attrs['aria-sort'], 'descending');
  assert.strictEqual(requests[requests.length - 1].params.sort, title.descKey);
  pickLibrarySort(view, forwardOnly.key);
  await tick();
  const beforeToggle = requests.length;
  view.toggleLibrarySortDirection();
  assert.strictEqual(requests.length, beforeToggle);
  assert.strictEqual(view.librarySortParam, forwardOnly.key);
  pickLibrarySort(view, '');
  await tick();
  assert.strictEqual(requests[requests.length - 1].params.sort, undefined);
  view.$destroy();
}

async function checkSecondaryAndCompatibility() {
  const details = deferred();
  const { view, requests } = createBrowser(({ path: route }) => (route.endsWith('/all')
    ? { ...primary(invalid), Metadata: [item(1)] }
    : details.promise));
  await tick();
  assert.deepStrictEqual(requests[1].params, { includeDetails: 1 });
  view.selectLibrarySort('year');
  await tick();
  assert.strictEqual(requests[2].params.sort, 'year');
  details.resolve({
    Type: typed([
      {
        ...title, default: 'asc', active: true, activeDirection: 'asc',
      },
      {
        key: 'year',
        title: 'Release year',
        descKey: 'year:desc,titleSort',
        defaultDirection: 'desc',
      },
      compound,
    ]),
  });
  await tick();
  assert.strictEqual(requests.length, 3);
  assert.strictEqual(view.librarySortParam, 'year');
  assert.strictEqual(view.nativeLibrarySorts.length, 3);
  pickLibrarySort(view, 'year');
  await tick();
  assert.strictEqual(requests[3].params.sort, 'year:desc,titleSort');
  view.$destroy();

  const fallback = createBrowser(({ path: route, params }) => {
    if (!route.endsWith('/all')) throw new Error('Synthetic discovery failure');
    return {
      ...(params.sort === 'title' ? primary([title, compound]) : {}),
      Metadata: [item(1)],
      totalSize: 1,
    };
  });
  await tick();
  assert.deepStrictEqual(fallback.view.librarySortOptions.map(({ key }) => key), [
    'title', 'year', 'duration', 'viewOffset',
  ]);
  fallback.view.selectLibrarySort('title');
  await tick();
  assert.strictEqual(fallback.view.librarySortParam, 'title');
  assert.deepStrictEqual(fallback.view.librarySortOptions.map(({ key }) => key), [
    'titleSort', compound.key, 'year', 'duration', 'viewOffset',
  ]);
  const controls = renderControls(fallback.view);
  assert.strictEqual(controls.picker.data.attrs.value.key, 'titleSort');
  const displayedTitle = controls.picker.data.attrs.value;
  assert.notDeepStrictEqual(displayedTitle, fallback.view.selectedLibrarySortOption);
  assert.strictEqual(controls.titleHeader.data.attrs['aria-sort'], 'ascending');
  assert.strictEqual(fallback.requests.length, 3);
  controls.button.data.on.click();
  await tick();
  assert.strictEqual(fallback.requests[3].params.sort, 'titleSort:desc');
  const sortedHeader = renderControls(fallback.view).titleHeader;
  assert.strictEqual(sortedHeader.data.attrs['aria-sort'], 'descending');
  fallback.view.selectLibrarySort('viewOffset');
  await tick();
  assert.strictEqual(fallback.requests[4].params.sort, 'viewOffset');
  const discovery = fallback.requests.filter(({ path: route }) => !route.endsWith('/all'));
  assert.strictEqual(discovery.length, 1);
  fallback.view.$destroy();
}

async function checkPaginationAndRetry() {
  let page = 0;
  const { view, requests } = createBrowser(() => {
    page += 1;
    if (page === 1) return { ...primary([title]), Metadata: [item(1)] };
    if (page === 2) throw new Error('Synthetic page failure');
    if (page === 3) return { offset: 0, Metadata: [item(99)] };
    if (page === 4) return { Metadata: [item(1)] };
    if (page === 5) return { offset: 1, Metadata: [item(2)] };
    return { size: 0 };
  });
  await tick();
  assert.strictEqual(view.stopNewContent, false);
  await view.fetchLibraryPage();
  assert.strictEqual(view.libraryPageFailed, true);
  assert.strictEqual(view.childrenAbortController, null);
  assert.strictEqual(view.contents.length, 1);
  await view.fetchLibraryPage();
  assert.strictEqual(view.libraryPageFailed, true);
  await view.fetchLibraryPage();
  assert.strictEqual(view.libraryPageFailed, true);
  assert.strictEqual(view.libraryOffset, 1);
  await view.fetchLibraryPage();
  assert.strictEqual(view.libraryPageFailed, false);
  assert.strictEqual(view.contents.length, 2);
  await view.fetchLibraryPage();
  assert.deepStrictEqual(requests.map(({ params }) => params['X-Plex-Container-Start']), [
    0, 1, 1, 1, 1, 2,
  ]);
  assert.strictEqual(view.stopNewContent, true);
  view.$destroy();

  const empty = createBrowser(() => ({ ...primary([title]), offset: 0, totalSize: 0 }), 'empty');
  await tick();
  assert.strictEqual(empty.view.contents.length, 0);
  assert.strictEqual(empty.view.stopNewContent, true);
  assert.strictEqual(empty.requests.length, 1);
  empty.view.$destroy();
}

async function checkEmptyTerminalPage(sectionId) {
  const isShow = sectionId === 'shows';
  const firstPage = {
    ...(isShow ? showPage() : primary([title])),
    Metadata: [item(1, isShow ? 'show' : 'movie')],
  };
  const { view, requests } = createBrowser(({ params }) => (
    params['X-Plex-Container-Start'] ? { offset: 0, size: 0 } : firstPage
  ), sectionId);
  await tick();
  assert.strictEqual(view.libraryTotal, null);
  await view.onIntersect([], null, true);
  assert.strictEqual(view.stopNewContent, true);
  assert.strictEqual(view.libraryPageFailed, false);
  assert.strictEqual(view.showLoadSentinel, false);
  assert.deepStrictEqual(view.contents.map(({ ratingKey }) => ratingKey), ['fixture-1']);
  await view.onIntersect([], null, true);
  assert.deepStrictEqual(requests.map(({ params }) => params['X-Plex-Container-Start']), [0, 1]);
  view.$destroy();
}

async function checkEmptyNonfinalPage(sectionId = 'movies') {
  let attempt = 0;
  const isShow = sectionId === 'shows';
  const type = isShow ? 'show' : 'movie';
  const { view, requests } = createBrowser(({ params }) => {
    const offset = params['X-Plex-Container-Start'];
    if (!offset) {
      return {
        ...(isShow ? showPage() : primary([title])), Metadata: [item(1, type)],
      };
    }
    attempt += 1;
    if (attempt === 1) return { offset: 0, size: 1 };
    if (attempt === 2) return { offset: 0, size: 0, totalSize: 2 };
    if (attempt === 3) return { offset, size: 0, totalSize: 2 };
    if (attempt === 4) return { offset, size: 0, Metadata: [] };
    return { offset, size: 1, Metadata: [item(2, type)] };
  }, sectionId);
  await tick();
  for (let retry = 0; retry < 4; retry += 1) {
    // Each empty response must keep the current offset available for another manual retry.
    // eslint-disable-next-line no-await-in-loop
    await view.fetchLibraryPage();
    assert.strictEqual(view.libraryPageFailed, true);
    assert.strictEqual(view.showLoadSentinel, false);
    assert.strictEqual(view.stopNewContent, false);
    assert.strictEqual(view.libraryOffset, 1);
    assert.deepStrictEqual(view.contents.map(({ ratingKey }) => ratingKey), ['fixture-1']);
  }
  await view.fetchLibraryPage();
  assert.strictEqual(view.libraryPageFailed, false);
  assert.strictEqual(view.stopNewContent, true);
  const loadedKeys = view.contents.map(({ ratingKey }) => ratingKey);
  const starts = requests.map(({ params }) => params['X-Plex-Container-Start']);
  assert.deepStrictEqual(loadedKeys, ['fixture-1', 'fixture-2']);
  assert.deepStrictEqual(starts, [0, 1, 1, 1, 1, 1]);
  view.$destroy();
}

async function checkRequestOwnership(nextSection = 'other') {
  const staleDetails = deferred();
  const stalePage = deferred();
  const supersededPage = deferred();
  const newPage = deferred();
  const { view, requests } = createBrowser(({ path: route, params }) => {
    if (!route.endsWith('/all')) return staleDetails.promise;
    if (route.includes(`/${nextSection}/`)) return newPage.promise;
    if (params.sort === 'duration') return supersededPage.promise;
    if (params['X-Plex-Container-Start']) return stalePage.promise;
    return { Metadata: [item(1)] };
  });
  await tick();
  const loadingMore = view.fetchLibraryPage();
  view.selectLibrarySort('duration');
  await tick();
  assert.strictEqual(requests[2].signal.aborted, true);
  const sortController = view.childrenAbortController;
  stalePage.resolve({ Metadata: [item(2)] });
  await loadingMore;
  assert.strictEqual(view.childrenAbortController, sortController);
  assert.strictEqual(view.contents.length, 0);

  view.sectionId = nextSection;
  await tick();
  assert.strictEqual(requests[1].signal.aborted, true);
  assert.strictEqual(requests[3].signal.aborted, true);
  assert.strictEqual(requests[4].params.sort, undefined);
  supersededPage.resolve({ ...primary([compound]), Metadata: [item(2)] });
  staleDetails.resolve({ Type: typed([compound]) });
  await tick();
  assert.strictEqual(view.nativeLibrarySorts, null);
  assert.strictEqual(view.childrenAbortController.signal.aborted, false);
  assert.strictEqual(view.contents.length, 0);
  const isShow = nextSection === 'shows';
  newPage.resolve({
    ...(isShow ? showPage() : primary([title])),
    Metadata: [item(3, isShow ? 'show' : 'movie')],
    totalSize: 1,
  });
  await tick();
  assert.strictEqual(view.contents[0].ratingKey, 'fixture-3');
  assert.strictEqual(view.nativeLibrarySorts[0].key, isShow ? showTitle.key : title.key);
  assert.strictEqual(view.childrenAbortController, null);
  view.machineIdentifier = 'fixture-second-server';
  await tick();
  assert.strictEqual(requests[5].machineIdentifier, 'fixture-second-server');
  assert.strictEqual(requests[5].params['X-Plex-Container-Start'], 0);
  assert.strictEqual(view.contents[0].machineIdentifier, 'fixture-second-server');
  view.$destroy();
}

async function checkTelevisionSorts() {
  const { view, requests, store } = createBrowser(() => ({
    ...showPage(), librarySectionID: 'shows', Metadata: [item(1, 'show')], totalSize: 1,
  }), 'shows');
  await tick();
  assert.strictEqual(requests.length, 1, 'Ordinary descriptors need no details request');
  assert.strictEqual(requests[0].params.sort, undefined);
  assert.deepStrictEqual(view.contents.map((show) => ({ ...show })), [{
    ...item(1, 'show'), librarySectionID: 'shows', machineIdentifier: 'fixture-server',
  }]);
  assert.deepStrictEqual(
    view.librarySortOptions.map(({ key }) => key),
    showSorts.map(({ key }) => key),
  );

  clickLibraryHeader(view, 0);
  await tick();
  assert.strictEqual(requests[1].params['X-Plex-Container-Start'], 0);
  assert.strictEqual(requests[1].params.sort, showTitle.key);
  assert.strictEqual(renderControls(view).titleHeader.data.attrs['aria-sort'], 'ascending');
  clickLibraryHeader(view, 1);
  await tick();
  assert.strictEqual(requests[2].params.sort, showYear.descKey);
  clickLibraryHeader(view, 2);
  await tick();
  assert.strictEqual(requests[3].params.sort, unwatched.descKey);
  clickLibraryHeader(view, 2);
  await tick();
  assert.strictEqual(requests[4].params.sort, unwatched.key);
  pickLibrarySort(view, lastEpisode.key);
  await tick();
  assert.strictEqual(requests[5].params.sort, lastEpisode.descKey);
  store.commit('TOGGLE_LIBRARY_LIST_VIEW');
  await tick();
  const tiles = [view._render()]; // eslint-disable-line no-underscore-dangle
  const picker = findNode(tiles, ({ tag }) => tag === 'v-select');
  assert.strictEqual(picker.data.attrs.value.key, lastEpisode.key);
  assert.strictEqual(view.libraryOffset, 1);
  assert.strictEqual(view.contents[0].type, 'show');
  assert.strictEqual(requests.length, 6);
  picker.data.on.input({ key: '' });
  await tick();
  assert.strictEqual(requests[6].params.sort, undefined);
  assert(requests.every(({ path: route }) => route === '/library/sections/shows/all'));
  view.$destroy();
}

async function checkCompoundColumnSorts(sectionId, compoundYear) {
  const isShow = sectionId === 'shows';
  const alternative = { ...compoundYear, key: 'year,rating', descKey: 'year:desc,rating' };
  const nativeSorts = [compoundYear, alternative];
  const hasExact = sectionId === 'movies';
  if (hasExact) nativeSorts.push(showYear);
  const { view, requests } = createBrowser(() => ({
    ...(isShow ? showPage(nativeSorts) : primary(nativeSorts)),
    Metadata: [item(1, isShow ? 'show' : 'movie')],
    totalSize: 1,
  }), sectionId);
  await tick();
  assert.deepStrictEqual(
    view.librarySortOptions.filter(({ title: label }) => label === 'Year').map(({ key }) => key),
    nativeSorts.map(({ key }) => key),
  );

  clickLibraryHeader(view, 1);
  await tick();
  assert.strictEqual(requests[1].params.sort, hasExact ? showYear.descKey : compoundYear.descKey);
  assert.strictEqual(libraryHeader(view, 1).data.attrs['aria-sort'], 'descending');

  pickLibrarySort(view, alternative.key);
  await tick();
  assert.strictEqual(requests[2].params.sort, alternative.descKey);
  clickLibraryHeader(view, 1);
  await tick();
  assert.strictEqual(requests[3].params.sort, alternative.key);
  assert.strictEqual(libraryHeader(view, 1).data.attrs['aria-sort'], 'ascending');
  view.$destroy();
}

async function checkLateCompoundColumnSort() {
  const details = deferred();
  const nativeYear = {
    ...showYear, key: 'show.year,show.titleSort', descKey: 'show.year:desc,show.titleSort',
  };
  const { view, requests } = createBrowser(({ path: route }) => (route.endsWith('/all')
    ? { Metadata: [item(1, 'show')], totalSize: 1 } : details.promise), 'shows');
  await tick();
  clickLibraryHeader(view, 1);
  await tick();
  assert.strictEqual(requests[2].params.sort, 'year');
  details.resolve({ Type: [{ type: 2, Sort: [nativeYear] }] });
  await tick();
  assert.strictEqual(requests.length, 3);
  assert.strictEqual(view.librarySortParam, 'year');
  assert.strictEqual(view.contents.length, 1);
  assert.strictEqual(renderControls(view).picker.data.attrs.value.key, nativeYear.key);
  assert.strictEqual(libraryHeader(view, 1).data.attrs['aria-sort'], 'ascending');
  clickLibraryHeader(view, 1);
  await tick();
  assert.strictEqual(requests[3].params.sort, nativeYear.descKey);
  assert.strictEqual(libraryHeader(view, 1).data.attrs['aria-sort'], 'descending');
  view.$destroy();
}

async function checkTelevisionCompatibilityAndRecovery() {
  const details = deferred();
  const { view, requests, store } = createBrowser(({ path: route, params }) => {
    if (!route.endsWith('/all')) return details.promise;
    if (params.sort === unwatched.descKey) throw new Error('Synthetic unsupported sort');
    return { ...primary([title]), Metadata: [item(1, 'show')], totalSize: 1 };
  }, 'shows');
  await tick();
  assert.deepStrictEqual(requests[1].params, { includeDetails: 1 });
  assert.deepStrictEqual(
    view.librarySortOptions.map(({ key }) => key),
    ['title', 'year', 'unviewedLeafCount'],
  );
  pickLibrarySort(view, 'title');
  await tick();
  assert.strictEqual(requests[2].params.sort, 'title');
  details.resolve({ Directory: [{ type: 2, Sort: showSorts }] });
  await tick();
  assert.strictEqual(requests.length, 3);
  assert.strictEqual(view.librarySortParam, 'title');
  assert.strictEqual(renderControls(view).picker.data.attrs.value.key, showTitle.key);
  pickLibrarySort(view, unwatched.key);
  await tick();
  assert.strictEqual(view.libraryPageFailed, true);
  assert.strictEqual(view.childrenAbortController, null);
  assert.strictEqual(view.showLoadSentinel, false);
  const tree = [view._render()]; // eslint-disable-line no-underscore-dangle
  const alert = findNode(tree, ({ tag }) => tag === 'v-alert');
  const [retry, useDefault] = alert.children.filter(({ tag }) => tag === 'v-btn');
  await retry.data.on.click();
  assert.strictEqual(view.libraryPageFailed, true);
  assert.deepStrictEqual(requests.slice(3).map(({ params }) => [
    params.sort, params['X-Plex-Container-Start'],
  ]), [[unwatched.descKey, 0], [unwatched.descKey, 0]]);
  useDefault.data.on.click();
  await tick();
  assert.strictEqual(requests[5].params.sort, undefined);
  assert.strictEqual(view.libraryPageFailed, false);
  assert.strictEqual(view.contents.length, 1);
  assert.strictEqual(requests.filter(({ path: route }) => !route.endsWith('/all')).length, 1);

  const items = await store.dispatch('plexservers/FETCH_LIBRARY_CONTENTS', {
    machineIdentifier: 'fixture-server', sectionId: 'shows', start: 0, size: 1,
  });
  assert.deepStrictEqual(items, [{
    ...item(1, 'show'), machineIdentifier: 'fixture-server', librarySectionID: undefined,
  }]);
  view.$destroy();
}

async function checkPersonalVideos() {
  const { view, requests } = createBrowser(() => ({
    ...primary([title]), Metadata: [{ ...item(1), viewOffset: 1000 }], totalSize: 1,
  }), 'videos');
  await tick();
  assert.strictEqual(requests.length, 1);
  assert.strictEqual(view.library.scanner, 'Plex Video Files');
  assert.strictEqual(view.librarySortOptions[0].key, title.key);
  assert.strictEqual(view.contents[0].type, 'movie');
  const tree = [view._render()]; // eslint-disable-line no-underscore-dangle
  const table = findNode(tree, ({ tag }) => tag === 'v-data-table');
  const slots = table.data.scopedSlots;
  assert.strictEqual(slots['item.duration']({ item: view.contents[0] })[0].text.trim(), '—');
  const progress = slots['item.viewOffset']({ item: view.contents[0] });
  assert(!findNode(progress, ({ tag }) => tag === 'span'));
  view.$destroy();
}

async function checkNavigation(sectionId, controller) {
  const isShow = sectionId === 'shows';
  const { view, store, destinations } = createBrowser(() => ({
    ...(isShow ? showPage() : primary([title])),
    Metadata: [item(1, isShow ? 'show' : 'movie')],
    totalSize: 1,
  }), sectionId, controller);
  await tick();
  let tree = [view._render()]; // eslint-disable-line no-underscore-dangle
  const table = findNode(tree, ({ tag }) => tag === 'v-data-table');
  table.data.on['click:row'](view.contents[0]);

  store.commit('TOGGLE_LIBRARY_LIST_VIEW');
  await tick();
  tree = [view._render()]; // eslint-disable-line no-underscore-dangle
  const tile = findNode(tree, (node) => node.componentOptions?.tag === 'PlexThumbnail');
  const thumb = new tile.componentOptions.Ctor({
    parent: view,
    propsData: tile.componentOptions.propsData,
    computed: {
      imgUrl: () => '',
      sizes: () => '',
      srcset: () => '',
      isInPlaylist: () => false,
      isNominated: () => false,
      showAddToPlaylistButton: () => false,
      showNominateButton: () => false,
    },
    beforeCreate() {
      Object.defineProperty(this, '$route', { value: view.$route });
    },
  });
  // eslint-disable-next-line no-underscore-dangle
  const card = findNode([thumb._render()], ({ tag }) => tag === 'v-card');
  destinations.push(router.resolve(card.data.attrs.to).route);
  destinations.forEach((route) => {
    assert.strictEqual(route.name, 'PlexMedia');
    assert.strictEqual(route.meta.protected, true);
    assert.deepStrictEqual(route.params, {
      machineIdentifier: 'fixture-server',
      ratingKey: 'fixture-1',
      room: 'fixture-room',
      server: 'socket.example.test',
    });
    assert.deepStrictEqual(route.query, controller ? { controller: '1' } : {});
  });
  assert.strictEqual(destinations.length, 2);
  thumb.$el = {}; // The Vue render test supplies no mounted thumbnail element.
  thumb.$destroy();
  view.$destroy();
}

// Mount only the sentinel subtree with Vue's real DOM patcher. The test DOM
// supplies node operations and observer events without a browser or a network.
function createSentinelMount() {
  class Element {
    constructor(tag, nodeType = 1) {
      this.tagName = tag.toUpperCase();
      this.nodeType = nodeType;
      this.children = [];
      this.attributes = new Map();
    }

    appendChild(node) {
      this.insertBefore(node, null);
    }

    insertBefore(node, before) {
      if (node.parentNode) node.parentNode.removeChild(node);
      const index = before ? this.children.indexOf(before) : this.children.length;
      this.children.splice(index, 0, node);
      Object.assign(node, { parentNode: this });
    }

    removeChild(node) {
      this.children.splice(this.children.indexOf(node), 1);
      Object.assign(node, { parentNode: null });
    }

    get nextSibling() {
      return this.parentNode?.children[this.parentNode.children.indexOf(this) + 1];
    }

    hasAttribute(name) {
      return this.attributes.has(name);
    }

    setAttribute(name, value) {
      this.attributes.set(name, value);
    }

    removeAttribute(name) {
      this.attributes.delete(name);
    }
  }

  const observe = [];
  function IntersectionObserver(callback) {
    let target;
    this.observe = (element) => {
      target = element;
      observe.push(() => {
        if (target === element) callback([{ target, isIntersecting: true }], this);
      });
    };
    this.unobserve = () => { target = null; };
  }

  const browserWindow = {
    navigator: { userAgent: 'Synthetic browser' },
    addEventListener() {},
    IntersectionObserver,
  };
  const document = {
    createElement: (tag) => new Element(tag),
    createComment: () => new Element('', 8),
  };
  const runtime = require.resolve('vue/dist/vue.runtime.common.dev.js');
  const browserModule = { exports: {} };
  const loadRuntime = vm.compileFunction(fs.readFileSync(runtime, 'utf8'), [
    'module', 'exports', 'window', 'document', 'process',
  ]);
  loadRuntime(browserModule, browserModule.exports, browserWindow, document, process);
  const BrowserVue = browserModule.exports;
  BrowserVue.config.productionTip = false;
  BrowserVue.config.devtools = false;
  BrowserVue.directive('intersect', Vue.options.directives.Intersect);

  const mount = new BrowserVue({
    data: () => ({ sentinel: null }),
    render(h) {
      const children = this.sentinel ? [h('div', {
        key: this.sentinel.key,
        directives: this.sentinel.directives.map(({ name, value }) => ({ name, value })),
      })] : [];
      return h('div', children);
    },
  });
  global.window = browserWindow;
  global.IntersectionObserver = IntersectionObserver;
  mount.$mount(new Element('div'));

  return {
    sync: async (view) => {
      const tree = [view._render()]; // eslint-disable-line no-underscore-dangle
      const sentinel = findNode(tree, (node) => node.data?.directives
        ?.some(({ name }) => name === 'intersect'));
      mount.sentinel = sentinel ? {
        key: sentinel.key,
        directives: sentinel.data.directives.map(({ name, value }) => ({ name, value })),
      } : null;
      await BrowserVue.nextTick();
    },
    observe,
    destroy: () => {
      mount.$destroy();
      delete global.window;
      delete global.IntersectionObserver;
    },
  };
}

async function checkTvSectionChange() {
  const oldPage = deferred();
  const newPage = deferred();
  const { view, requests } = createBrowser(({ path: route, params }) => {
    if (route.endsWith('/other-shows/all')) return newPage.promise;
    if (params['X-Plex-Container-Start']) return oldPage.promise;
    return { ...showPage(), Metadata: [item(1, 'show')], totalSize: 2 };
  }, 'shows');
  const mount = createSentinelMount();
  try {
    await tick();
    await mount.sync(view);
    assert.strictEqual(mount.observe.length, 1);
    mount.observe.shift()();
    view.sectionId = 'other-shows';
    await tick();
    await mount.sync(view);
    assert.strictEqual(requests[1].signal.aborted, true);
    assert.strictEqual(mount.observe.length, 0, 'The sentinel stays hidden while loading');
    assert.strictEqual(requests.length, 3, 'The new section must load without a new intersection');
    assert.strictEqual(requests[2].path, '/library/sections/other-shows/all');
    oldPage.resolve({ Metadata: [item(3, 'show')] });
    await tick();
    assert.strictEqual(view.contents.length, 0);
    assert.strictEqual(view.childrenAbortController.signal, requests[2].signal);
    newPage.resolve({ ...showPage(), Metadata: [item(2, 'show')], totalSize: 1 });
    await tick();
    assert.deepStrictEqual(view.contents.map(({ ratingKey }) => ratingKey), ['fixture-2']);
  } finally {
    mount.destroy();
    view.$destroy();
  }
}

async function checkSentinelRearms(sectionId = 'movies') {
  const isShow = sectionId === 'shows';
  const type = isShow ? 'show' : 'movie';
  const secondPage = deferred();
  const { view, requests } = createBrowser(({ params }) => {
    const start = params['X-Plex-Container-Start'];
    if (start === 1) return secondPage.promise;
    return {
      ...(isShow ? showPage() : primary([title])), Metadata: [item(start + 1, type)], totalSize: 3,
    };
  }, sectionId);
  const mount = createSentinelMount();
  try {
    await tick();
    await mount.sync(view);
    assert.strictEqual(mount.observe.length, 1);
    mount.observe.shift()();
    await mount.sync(view);
    assert.strictEqual(mount.observe.length, 0);
    secondPage.resolve({ offset: 1, Metadata: [item(2, type)], totalSize: 3 });
    await tick();
    await mount.sync(view);
    assert.strictEqual(mount.observe.length, 1);
    mount.observe.shift()();
    await tick();
    await mount.sync(view);
    assert.strictEqual(mount.observe.length, 0);
    assert.strictEqual(view.contents.length, 3);
    const starts = requests.map(({ params }) => params['X-Plex-Container-Start']);
    assert.deepStrictEqual(starts, [0, 1, 2]);
  } finally {
    mount.destroy();
    view.$destroy();
  }
}

async function checkMobileLabels(sectionId, expectedLabels) {
  const isShow = sectionId === 'shows';
  const page = {
    ...(isShow ? showPage() : primary([title])),
    Metadata: [item(1, isShow ? 'show' : 'movie')],
    totalSize: 1,
  };
  const { view } = createBrowser(() => page, sectionId);
  const root = new Vue({ vuetify: new Vuetify() });
  await tick();
  view.$vuetify.breakpoint.mobile = true;
  const tree = [view._render()]; // eslint-disable-line no-underscore-dangle
  const movieTable = findNode(tree, (node) => node.componentOptions?.tag === 'v-data-table');
  const picker = findNode(tree, (node) => node.componentOptions?.tag === 'v-select');
  const props = movieTable.componentOptions.propsData;
  assert(picker);
  assert.strictEqual(props.hideDefaultHeader, false);
  assert.strictEqual(props.disableSort, true);
  assert.strictEqual(props.disablePagination, true);
  const DataTable = movieTable.componentOptions.Ctor;
  const table = new DataTable({ parent: root, propsData: { ...props, mobileBreakpoint: 800 } });
  table.$vuetify.breakpoint.width = 500;
  assert.strictEqual(table.isMobile, true);
  const row = table.genDefaultSimpleRow(view.contents[0], 0);
  const labels = row.children.flatMap((cell) => cell.children)
    .filter((child) => child.data?.staticClass === 'v-data-table__mobile-row__header')
    .map((child) => child.children[0].text);
  assert.deepStrictEqual(labels, expectedLabels);
  view.$destroy();
}

async function main() {
  checkDescriptors();
  await checkPrimaryAndControls();
  await checkSecondaryAndCompatibility();
  await checkPaginationAndRetry();
  await Promise.all(['movies', 'shows', 'videos'].flatMap((sectionId) => [
    checkEmptyTerminalPage(sectionId), checkEmptyNonfinalPage(sectionId),
  ]));
  await checkRequestOwnership();
  await checkRequestOwnership('shows');
  await checkTelevisionSorts();
  await checkCompoundColumnSorts('shows', {
    ...showYear, key: 'year,titleSort', descKey: 'year:desc,titleSort',
  });
  await checkCompoundColumnSorts('movies', {
    ...showYear,
    key: 'movie.year:nullsLast,movie.titleSort',
    descKey: 'movie.year:desc:nullsLast,movie.titleSort',
  });
  await checkCompoundColumnSorts('videos', {
    ...showYear, key: 'movie.year,movie.titleSort', descKey: 'movie.year:desc,movie.titleSort',
  });
  await checkLateCompoundColumnSort();
  await checkTelevisionCompatibilityAndRecovery();
  await checkPersonalVideos();
  await checkNavigation('movies', false);
  await checkNavigation('shows', true);
  Vue.use(Vuetify);
  await checkTvSectionChange();
  await checkSentinelRearms();
  await checkSentinelRearms('shows');
  await checkMobileLabels('movies', ['Title', 'Year', 'Duration', 'Progress']);
  await checkMobileLabels('shows', ['Title', 'Year', 'Unplayed']);
  console.log('PASS native library sorting, pagination, mobile labels, and room navigation');
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

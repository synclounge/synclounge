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
    if (request === '@/mixins/contentlink') return {};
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

const { getPlexMovieSorts } = load('utils/plexmoviesort.js');
const libraryActions = load('store/modules/plexservers/actions.js').default;
const libraryView = load('views/PlexLibrary.vue').default;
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
const item = (number) => ({ ratingKey: `fixture-${number}`, title: `Synthetic movie ${number}` });
const tick = () => new Promise((resolve) => { setImmediate(resolve); });

function deferred() {
  let resolve;
  const promise = new Promise((complete) => { resolve = complete; });
  return { promise, resolve };
}

function createBrowser(respond, sectionId = 'movies') {
  const requests = [];
  const libraries = {
    movies: { title: 'Synthetic movies', type: 'movie', size: 57 },
    empty: { title: 'Synthetic empty library', type: 'movie', size: 0 },
    other: { title: 'Synthetic other movies', type: 'movie', size: 2 },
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
    store,
    propsData: { machineIdentifier: 'fixture-server', sectionId },
    beforeCreate() {
      this.$vuetify = { breakpoint: Vue.observable({ mobile: false }) };
    },
  });
  return { view, requests, store };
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
  return { picker, titleHeader, button };
}

function pickMovieSort(view, key) {
  const { picker } = renderControls(view);
  picker.data.on.input(picker.data.attrs.items.find((option) => option.key === key));
}

function checkDescriptors() {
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
  assert.deepStrictEqual(getPlexMovieSorts(primary(descriptors)), expected);
  assert.deepStrictEqual(getPlexMovieSorts({ Type: typed(descriptors) }), expected);
  assert.deepStrictEqual(getPlexMovieSorts({ Directory: typed(descriptors) }), expected);
  assert.deepStrictEqual(getPlexMovieSorts({
    ...primary([null, random]), Type: [{ type: 'show', Sort: descriptors }],
  }), []);
  assert.deepStrictEqual(getPlexMovieSorts({ Type: { Sort: descriptors } }), []);
  assert.deepStrictEqual(getPlexMovieSorts(undefined), []);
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
  assert.deepStrictEqual(view.movieSortOptions.map(({ key }) => key), [
    title.key, compound.key, forwardOnly.key, 'year', 'duration', 'viewOffset',
  ]);
  assert.strictEqual(renderControls(view).picker.data.attrs.value.key, '');
  pickMovieSort(view, compound.key);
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
  assert.strictEqual(view.movieOffset, 57);
  assert.strictEqual(view.contents.length, 57);
  assert.strictEqual(view.movieSortParam, compound.descKey);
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
  pickMovieSort(view, forwardOnly.key);
  await tick();
  const beforeToggle = requests.length;
  view.toggleMovieSortDirection();
  assert.strictEqual(requests.length, beforeToggle);
  assert.strictEqual(view.movieSortParam, forwardOnly.key);
  pickMovieSort(view, '');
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
  view.selectMovieSort('year');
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
  assert.strictEqual(view.movieSortParam, 'year');
  assert.strictEqual(view.nativeMovieSorts.length, 3);
  pickMovieSort(view, 'year');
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
  assert.deepStrictEqual(fallback.view.movieSortOptions.map(({ key }) => key), [
    'title', 'year', 'duration', 'viewOffset',
  ]);
  fallback.view.selectMovieSort('title');
  await tick();
  assert.strictEqual(fallback.view.movieSortParam, 'title');
  assert.deepStrictEqual(fallback.view.movieSortOptions.map(({ key }) => key), [
    'titleSort', compound.key, 'year', 'duration', 'viewOffset',
  ]);
  const controls = renderControls(fallback.view);
  assert.strictEqual(controls.picker.data.attrs.value.key, 'titleSort');
  const displayedTitle = controls.picker.data.attrs.value;
  assert.notDeepStrictEqual(displayedTitle, fallback.view.selectedMovieSortOption);
  assert.strictEqual(controls.titleHeader.data.attrs['aria-sort'], 'ascending');
  assert.strictEqual(fallback.requests.length, 3);
  controls.button.data.on.click();
  await tick();
  assert.strictEqual(fallback.requests[3].params.sort, 'titleSort:desc');
  const sortedHeader = renderControls(fallback.view).titleHeader;
  assert.strictEqual(sortedHeader.data.attrs['aria-sort'], 'descending');
  fallback.view.selectMovieSort('viewOffset');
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
    if (page === 3) return { offset: 0, Metadata: [item(1)] };
    if (page === 4) return { Metadata: [item(1)] };
    if (page === 5) return { offset: 1, Metadata: [item(2)] };
    return { size: 0 };
  });
  await tick();
  assert.strictEqual(view.stopNewContent, false);
  await view.fetchMoviePage();
  assert.strictEqual(view.moviePageFailed, true);
  assert.strictEqual(view.childrenAbortController, null);
  assert.strictEqual(view.contents.length, 1);
  await view.fetchMoviePage();
  assert.strictEqual(view.moviePageFailed, true);
  await view.fetchMoviePage();
  assert.strictEqual(view.moviePageFailed, true);
  assert.strictEqual(view.movieOffset, 1);
  await view.fetchMoviePage();
  assert.strictEqual(view.moviePageFailed, false);
  assert.strictEqual(view.contents.length, 2);
  await view.fetchMoviePage();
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

async function checkEmptyNonfinalPage() {
  let attempt = 0;
  const { view, requests } = createBrowser(({ params }) => {
    const offset = params['X-Plex-Container-Start'];
    if (!offset) return { ...primary([title]), Metadata: [item(1)], totalSize: 2 };
    attempt += 1;
    if (attempt === 1) return { offset, size: 0, totalSize: 2 };
    if (attempt === 2) return { offset, size: 0, Metadata: [] };
    return { offset, size: 1, Metadata: [item(2)] };
  });
  await tick();
  await view.fetchMoviePage();
  assert.strictEqual(view.moviePageFailed, true);
  assert.strictEqual(view.showLoadSentinel, false);
  assert.strictEqual(view.stopNewContent, false);
  assert.strictEqual(view.movieOffset, 1);
  assert.deepStrictEqual(view.contents.map(({ ratingKey }) => ratingKey), ['fixture-1']);
  await view.fetchMoviePage();
  assert.strictEqual(view.moviePageFailed, true);
  assert.strictEqual(view.movieOffset, 1);
  await view.fetchMoviePage();
  assert.strictEqual(view.moviePageFailed, false);
  assert.strictEqual(view.stopNewContent, true);
  const loadedKeys = view.contents.map(({ ratingKey }) => ratingKey);
  const starts = requests.map(({ params }) => params['X-Plex-Container-Start']);
  assert.deepStrictEqual(loadedKeys, ['fixture-1', 'fixture-2']);
  assert.deepStrictEqual(starts, [0, 1, 1, 1]);
  view.$destroy();
}

async function checkRequestOwnership() {
  const staleDetails = deferred();
  const stalePage = deferred();
  const supersededPage = deferred();
  const newPage = deferred();
  const { view, requests } = createBrowser(({ path: route, params }) => {
    if (!route.endsWith('/all')) return staleDetails.promise;
    if (route.includes('/other/')) return newPage.promise;
    if (params.sort === 'duration') return supersededPage.promise;
    if (params['X-Plex-Container-Start']) return stalePage.promise;
    return { Metadata: [item(1)] };
  });
  await tick();
  const loadingMore = view.fetchMoviePage();
  view.selectMovieSort('duration');
  await tick();
  assert.strictEqual(requests[2].signal.aborted, true);
  const sortController = view.childrenAbortController;
  stalePage.resolve({ Metadata: [item(2)] });
  await loadingMore;
  assert.strictEqual(view.childrenAbortController, sortController);
  assert.strictEqual(view.contents.length, 0);

  view.sectionId = 'other';
  await tick();
  assert.strictEqual(requests[1].signal.aborted, true);
  assert.strictEqual(requests[3].signal.aborted, true);
  assert.strictEqual(requests[4].params.sort, undefined);
  supersededPage.resolve({ ...primary([compound]), Metadata: [item(2)] });
  staleDetails.resolve({ Type: typed([compound]) });
  await tick();
  assert.strictEqual(view.nativeMovieSorts, null);
  assert.strictEqual(view.childrenAbortController.signal.aborted, false);
  assert.strictEqual(view.contents.length, 0);
  newPage.resolve({ ...primary([title]), Metadata: [item(3)], totalSize: 1 });
  await tick();
  assert.strictEqual(view.contents[0].ratingKey, 'fixture-3');
  assert.strictEqual(view.nativeMovieSorts[0].key, title.key);
  assert.strictEqual(view.childrenAbortController, null);
  view.machineIdentifier = 'fixture-second-server';
  await tick();
  assert.strictEqual(requests[5].machineIdentifier, 'fixture-second-server');
  assert.strictEqual(requests[5].params['X-Plex-Container-Start'], 0);
  assert.strictEqual(view.contents[0].machineIdentifier, 'fixture-second-server');
  view.$destroy();
}

async function checkNonMovieContract() {
  const { view, requests, store } = createBrowser(() => ({
    librarySectionID: 'shows', Metadata: [item(1)], totalSize: 1,
  }), 'shows');
  await tick();
  assert.strictEqual(requests.length, 0);
  await view.onIntersect([], null, true);
  assert.strictEqual(requests[0].params.sort, undefined);
  assert.deepStrictEqual(view.contents.map((movie) => ({ ...movie })), [{
    ...item(1), librarySectionID: 'shows', machineIdentifier: 'fixture-server',
  }]);
  view.sortBy = ['viewedLeafCount'];
  view.sortDesc = [true];
  await tick();
  assert.strictEqual(requests[1].params.sort, 'unviewedLeafCount:desc');
  assert.strictEqual(requests[1].params['X-Plex-Container-Start'], 0);
  store.commit('TOGGLE_LIBRARY_LIST_VIEW');
  await tick();
  assert.strictEqual(view.sortBy.length, 0);
  assert(requests.every(({ path: route }) => route === '/library/sections/shows/all'));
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
  const { view, requests } = createBrowser(({ path: route }) => (
    route.endsWith('/shows/all') ? oldPage.promise : newPage.promise
  ), 'shows');
  const mount = createSentinelMount();
  try {
    await mount.sync(view);
    assert.strictEqual(mount.observe.length, 1);
    mount.observe.shift()();
    view.sectionId = 'other-shows';
    await tick();
    await mount.sync(view);
    assert.strictEqual(requests[0].signal.aborted, true);
    assert.strictEqual(mount.observe.length, 0, 'The still-visible sentinel was reused');
    assert.strictEqual(requests.length, 2, 'The new section must load without a new intersection');
    assert.strictEqual(requests[1].path, '/library/sections/other-shows/all');
    oldPage.resolve({ Metadata: [item(1)] });
    await tick();
    assert.strictEqual(view.contents.length, 0);
    assert.strictEqual(view.childrenAbortController.signal, requests[1].signal);
    newPage.resolve({ Metadata: [item(2)] });
    await tick();
    assert.deepStrictEqual(view.contents.map(({ ratingKey }) => ratingKey), ['fixture-2']);
  } finally {
    mount.destroy();
    view.$destroy();
  }
}

async function checkMovieSentinelRearms() {
  const secondPage = deferred();
  const { view, requests } = createBrowser(({ params }) => {
    const start = params['X-Plex-Container-Start'];
    if (start === 1) return secondPage.promise;
    return { ...primary([title]), Metadata: [item(start + 1)], totalSize: 3 };
  });
  const mount = createSentinelMount();
  try {
    await tick();
    await mount.sync(view);
    assert.strictEqual(mount.observe.length, 1);
    mount.observe.shift()();
    await mount.sync(view);
    assert.strictEqual(mount.observe.length, 0);
    secondPage.resolve({ offset: 1, Metadata: [item(2)], totalSize: 3 });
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

async function checkMobileMovieLabels() {
  const page = { ...primary([title]), Metadata: [item(1)], totalSize: 1 };
  const { view } = createBrowser(() => page);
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
  assert.deepStrictEqual(labels, ['Title', 'Year', 'Duration', 'Progress']);
  view.$destroy();
}

async function main() {
  checkDescriptors();
  await checkPrimaryAndControls();
  await checkSecondaryAndCompatibility();
  await checkPaginationAndRetry();
  await checkEmptyNonfinalPage();
  await checkRequestOwnership();
  await checkNonMovieContract();
  Vue.use(Vuetify);
  await checkTvSectionChange();
  await checkMovieSentinelRearms();
  await checkMobileMovieLabels();
  console.log('PASS native movie sorting, pagination, mobile labels, and sentinel lifecycle');
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

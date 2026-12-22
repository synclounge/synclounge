/* eslint-env node */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const Vue = require('vue');
const Vuex = require('vuex');
// The Vue CLI already supplies Babel for loading the production scripts.
// eslint-disable-next-line import/no-extraneous-dependencies
const { transformSync } = require('@babel/core');
const { parse } = require('vue/compiler-sfc');

Vue.use(Vuex);

const emitted = [];
const controllerMessages = [];
const controllerSource = 'movienight-controller';
let connected = true;

function load(relativePath) {
  const filename = path.resolve(__dirname, '../src', relativePath);
  const source = fs.readFileSync(filename, 'utf8');
  const script = filename.endsWith('.vue') ? parse({ source, filename }).script.content : source;
  const { code } = transformSync(script, {
    babelrc: false,
    configFile: false,
    plugins: ['@babel/plugin-transform-modules-commonjs'],
  });
  const testModule = { exports: {} };
  const testRequire = (request) => {
    switch (request) {
      case 'vuex':
        return Vuex;
      case '@/socket':
        return { emit: (event) => emitted.push(event), isConnected: () => connected };
      case '@/utils/movienightcontrollerchannel':
        return {
          movieNightControllerMessageSource: controllerSource,
          postMovieNightControllerMessage: (message) => controllerMessages.push(message),
        };
      case '@/utils/plexroomitem':
        return load('utils/plexroomitem.js');
      case 'caf':
      case 'vanilla-tilt':
      case '@/utils/sizing':
      case '@/mixins/contentTitle':
      case '@/mixins/contentlink':
      case '@/mixins/duration':
      case '@/mixins/linkwithroom':
      case '@/mixins/playmedia':
        return {};
      default:
        throw new Error(`Unexpected import: ${request} in ${filename}`);
    }
  };
  vm.compileFunction(code, ['exports', 'require'], { filename })(testModule.exports, testRequire);
  return testModule.exports;
}

const actions = load('store/modules/movienight/actions.js').default;
const getters = load('store/modules/movienight/getters.js').default;
const mutations = load('store/modules/movienight/mutations.js').default;
const state = load('store/modules/movienight/state.js').default;
const bridge = load('mixins/movienightcontrollerbridge.js').default;
const searchComponent = load('components/MovieNightNominationSearch.vue').default;
const itemComponent = load('components/PlexItem.vue').default;
const thumbnailComponent = load('components/PlexThumbnail.vue').default;
const panelComponent = load('components/MovieNightPanel.vue').default;
const pollComponent = load('components/MovieNightPoll.vue').default;

const movie = Object.freeze({
  title: 'A movie',
  year: '2024',
  type: 'movie',
  ratingKey: '123',
  key: '/library/metadata/123',
  machineIdentifier: 'server-a',
  thumb: '/thumb',
  art: '/art',
  duration: 2400000,
  summary: 'Excluded by the legacy client projection',
  source: 'ignored',
  id: 99,
  nominationKey: 'ignored',
  playlistKey: 'ignored',
  approvalCount: 2,
  Media: [],
});
const moviePayload = {
  source: 'plex',
  title: 'A movie',
  year: '2024',
  type: 'movie',
  ratingKey: '123',
  key: '/library/metadata/123',
  machineIdentifier: 'server-a',
  thumb: '/thumb',
  art: '/art',
  duration: 2400000,
};
const movieKey = 'plex:server-a:123';
const nominationEvent = 'movieNightAddNomination';
const playlistEvent = 'movieNightAddPlaylistItem';

const store = new Vuex.Store({
  modules: {
    movienight: {
      namespaced: true, actions, getters, mutations, state,
    },
    synclounge: {
      namespaced: true,
      state: () => ({ inRoom: true, host: true }),
      getters: {
        IS_IN_ROOM: ({ inRoom }) => inRoom,
        AM_I_HOST: ({ host }) => host,
      },
    },
    plexservers: { namespaced: true, getters: { GET_PLEX_SERVER: () => () => ({}) } },
  },
});
const roomState = store.state.movienight;

function createView(component, propsData, controller = false) {
  return new Vue({
    ...component,
    store,
    propsData,
    watch: {},
    beforeCreate() {
      this.$route = { query: controller ? { controller: '1' } : {}, params: { room: 'test' } };
    },
  });
}

function expectEvent(eventName, expectedPayload, submit) {
  const previousCount = emitted.length;
  submit();
  assert.strictEqual(emitted.length, previousCount + 1);
  assert.deepStrictEqual(emitted[previousCount], { eventName, data: expectedPayload });
}

async function main() {
  const search = createView(searchComponent);
  const keyCases = [
    [movie, movieKey, {}],
    [{ ...movie, ratingKey: 123 }, movieKey, { ratingKey: 123 }],
    [{ ...movie, ratingKey: '0' }, 'plex:server-a:0', { ratingKey: '0' }],
    [{ ...movie, ratingKey: 0 }, null, { ratingKey: 0 }],
    [{ ...movie, ratingKey: '' }, null, { ratingKey: '' }],
    [{ ...movie, ratingKey: undefined }, null, { ratingKey: undefined }],
    [{ ...movie, machineIdentifier: null }, null, { machineIdentifier: null }],
    [{ ...movie, machineIdentifier: ' server:b ' }, 'plex: server:b :123',
      { machineIdentifier: ' server:b ' }],
  ];
  keyCases.forEach(([item, expectedKey, fields]) => {
    assert.strictEqual(search.nominationKey(item), expectedKey);
    assert.strictEqual(search.playlistKey(item), expectedKey);
    expectEvent(nominationEvent, { ...moviePayload, ...fields, nominationKey: expectedKey }, () => {
      search.nominate(item, () => {});
    });
    if (expectedKey) {
      expectEvent(playlistEvent, { ...moviePayload, ...fields, playlistKey: expectedKey }, () => {
        search.addToPlaylist(item);
      });
    }
  });

  ['movie', 'episode', 'show', 'series', 'season'].forEach((type) => {
    const item = { ...movie, type };
    const nominatable = ['movie', 'episode', 'show', 'series'].includes(type);
    const playable = type === 'movie' || type === 'episode';
    assert.strictEqual(search.isNominatable(item), nominatable);
    assert.strictEqual(Boolean(search.canAddToPlaylist(item)), playable);
    const libraryItem = createView(itemComponent, { metadata: item });
    assert.strictEqual(Boolean(libraryItem.showNominateButton), playable);
    assert.strictEqual(Boolean(libraryItem.showAddToPlaylistButton), playable);
    const thumbnail = createView(thumbnailComponent, { content: item });
    assert.strictEqual(Boolean(thumbnail.showNominateButton), playable);
    assert.strictEqual(Boolean(thumbnail.showAddToPlaylistButton), playable);
    if (nominatable) {
      expectEvent(nominationEvent, { ...moviePayload, type, nominationKey: movieKey }, () => {
        search.nominate(item, () => {});
      });
    }
  });

  const episode = { ...movie, type: 'episode' };
  const libraryItem = createView(itemComponent, { metadata: episode });
  const thumbnail = createView(thumbnailComponent, { content: movie });
  expectEvent(playlistEvent, { ...moviePayload, type: 'episode', playlistKey: movieKey }, () => {
    libraryItem.addToPlaylist();
  });
  expectEvent(nominationEvent, { ...moviePayload, nominationKey: movieKey }, () => {
    thumbnail.nominateContent();
  });

  const panel = createView(panelComponent);
  const poll = createView(pollComponent);
  roomState.activePoll = {
    status: 'closed', candidates: [movie], votesBySocketId: { voter: [99] },
  };
  expectEvent(playlistEvent, { ...moviePayload, playlistKey: movieKey }, () => {
    panel.addNominationToPlaylist(movie);
  });
  expectEvent(playlistEvent, { ...moviePayload, playlistKey: movieKey }, () => {
    poll.addTopResultToPlaylist();
  });
  const series = { ...movie, type: 'series' };
  assert.strictEqual(Boolean(panel.canAddNominationToPlaylist(series)), false);
  roomState.activePoll.candidates = [{ ...movie, type: 'show' }];
  assert.strictEqual(Boolean(poll.canAddTopResultToPlaylist), false);
  roomState.activePoll.candidates = [movie];

  const controller = createView(searchComponent, {}, true);
  roomState.controllerStatus.active = true;
  controller.nominate(movie, () => {});
  controller.addToPlaylist(movie);
  assert.deepStrictEqual(controllerMessages, [
    {
      room: 'test', type: 'command', command: 'addPlexNomination', payload: movie,
    },
    {
      room: 'test', type: 'command', command: 'addPlexPlaylistItem', payload: movie,
    },
  ]);
  const host = createView(bridge);
  const deliver = (message) => host.handleMovieNightControllerMessage({
    data: { source: controllerSource, ...message },
  });
  expectEvent(nominationEvent, { ...moviePayload, nominationKey: movieKey }, () => {
    deliver(controllerMessages[0]);
  });
  expectEvent(playlistEvent, { ...moviePayload, playlistKey: movieKey }, () => {
    deliver(controllerMessages[1]);
  });
  const beforeTransfer = emitted.length;
  store.state.synclounge.host = false;
  await deliver(controllerMessages[0]);
  await deliver(controllerMessages[1]);
  await host.handleMovieNightControllerHostMessage({
    ...controllerMessages[1],
    get payload() {
      throw new Error('The old host must reject the command before reading Plex data');
    },
  });
  assert.strictEqual(emitted.length, beforeTransfer);
  assert.strictEqual(host.movieNightControllerStatus.active, false);

  store.state.synclounge.host = true;
  connected = false;
  search.nominate(movie, () => {});
  search.nominate({ ...movie, ratingKey: 123 }, () => assert.fail('Duplicate selected'));
  search.nominate({ ...movie, machineIdentifier: 'server-b' }, () => {});
  search.nominate({ ...movie, ratingKey: '456' }, () => {});
  assert.deepStrictEqual(roomState.nominations.map(({ nominationKey }) => nominationKey), [
    movieKey, 'plex:server-b:123', 'plex:server-a:456',
  ]);
  assert.deepStrictEqual(roomState.nominations[0], {
    ...moviePayload, id: 1, nominationKey: movieKey,
  });
  await deliver(controllerMessages[1]);
  panel.addNominationToPlaylist(movie);
  poll.addTopResultToPlaylist();
  assert.strictEqual(roomState.playlist.length, 1);
  assert.deepStrictEqual({ ...roomState.playlist[0] }, {
    ...moviePayload, id: 1, playlistKey: movieKey,
  });
  assert.strictEqual(emitted.length, beforeTransfer);

  store.state.synclounge.inRoom = false;
  connected = true;
  await store.dispatch('movienight/ADD_NOMINATION', { title: 'Manual choice' });
  assert.deepStrictEqual(roomState.nominations[3], {
    id: 4, title: 'Manual choice', source: 'manual', nominationKey: null,
  });
  assert.strictEqual(emitted.length, beforeTransfer);

  console.log('PASS Plex room item identity, payloads, eligibility, and controller checks');
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

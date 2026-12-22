/* eslint-env node */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const Vue = require('vue');
const Vuex = require('vuex');
// The Vue CLI already supplies Babel for loading the component script.
// eslint-disable-next-line import/no-extraneous-dependencies
const { transformSync } = require('@babel/core');
const { compileTemplate, parse } = require('vue/compiler-sfc');

const compileScript = (source) => transformSync(source, {
  babelrc: false,
  configFile: false,
  plugins: ['@babel/plugin-transform-modules-commonjs'],
}).code;

const filename = path.join(__dirname, '../src/components/MovieNightNominationSearch.vue');
const { script, template } = parse({ source: fs.readFileSync(filename, 'utf8'), filename });
const code = compileScript(script.content);
const adapterPath = path.join(__dirname, '../src/utils/plexroomitem.js');
const adapter = {};
vm.runInNewContext(compileScript(fs.readFileSync(adapterPath, 'utf8')), {
  exports: adapter,
}, { filename: adapterPath });

const controllerMessages = [];
const imports = {
  caf: {},
  vuex: Vuex,
  '@/mixins/contentTitle': {},
  '@/utils/movienightcontrollerchannel': {
    postMovieNightControllerMessage: (message) => controllerMessages.push(message),
  },
  '@/utils/plexroomitem': adapter,
};
const componentModule = { exports: {} };
vm.runInNewContext(code, {
  exports: componentModule.exports,
  require(request) {
    assert.ok(imports[request], `Unexpected import: ${request}`);
    return imports[request];
  },
}, { filename });

const duplicate = {
  title: 'Same title', type: 'movie', machineIdentifier: 'server-a', ratingKey: '123',
};
const distinctItems = [
  { ...duplicate, machineIdentifier: 'server-b' },
  { ...duplicate, ratingKey: '456' },
];
const query = 'Same';
const component = componentModule.exports.default;
const compiled = compileTemplate({ source: template.content, filename });
assert.deepStrictEqual(compiled.errors, []);
const render = vm.runInNewContext(
  `${compiled.code};\n({ render, staticRenderFns })`,
  {},
  { filename },
);
const findNode = (node, predicate) => (
  predicate(node) ? node : (node.children || []).map((child) => findNode(child, predicate))
    .find(Boolean)
);

[false, true].forEach((controller) => {
  const nominations = [];
  const playlistAdds = [];
  const selections = [];
  const search = new Vue({
    ...component,
    ...render,
    computed: {
      ...component.computed,
      AM_I_HOST: () => !controller,
      IS_IN_ROOM: () => !controller,
      IS_CONTROLLER_ACTIVE: () => controller,
      IS_NOMINATED: () => (key) => key === 'plex:server-a:123',
      IS_IN_PLAYLIST: () => () => false,
      GET_MEDIA_IMAGE_URL: () => () => '',
    },
    watch: {},
    beforeCreate() {
      this.$route = { query: controller ? { controller: '1' } : {}, params: { room: 'test-room' } };
    },
    methods: {
      ...component.methods,
      getTitle: (item) => item.title,
      getSecondaryTitle: () => 'Movie',
      ADD_NOMINATION: (item) => nominations.push(item),
      ADD_PLAYLIST_ITEM: (item) => playlistAdds.push(item),
    },
  });

  const renderResult = (item) => {
    const slot = render.render.call(search).data.scopedSlots.item;
    const rows = slot({
      item,
      attrs: { role: 'option', ripple: true },
      on: {
        // Vuetify would normally select the item and replace the search text.
        click: () => {
          selections.push(item);
          search.query = item.title;
        },
      },
    });
    return rows.flat(Infinity).find(({ tag }) => tag === 'v-list-item');
  };
  const messagesBefore = controllerMessages.length;

  search.query = query;
  search.items = [duplicate, ...distinctItems];
  const row = renderResult(duplicate);
  assert.ok(findNode(row, (node) => node.text?.trim() === 'Already nominated'));
  assert.strictEqual(row.data.attrs.tabindex, -1);
  row.data.on.click();
  assert.strictEqual(search.query, query);
  assert.strictEqual(search.items.length, 3);
  assert.deepStrictEqual(selections, []);
  assert.deepStrictEqual(nominations, []);
  assert.strictEqual(controllerMessages.length, messagesBefore);

  const playlistButton = findNode(
    row,
    (node) => node.data?.attrs?.['aria-label'] === 'Add to playlist',
  );
  assert.ok(playlistButton);
  playlistButton.data.on.click({ stopPropagation() {} });

  distinctItems.forEach((item) => {
    search.query = query;
    const result = renderResult(item);
    assert.strictEqual(result.data.attrs.tabindex, 0);
    result.data.on.click();
    assert.strictEqual(search.query, null);
  });
  assert.deepStrictEqual(selections, distinctItems);
  if (controller) {
    const messages = controllerMessages.slice(messagesBefore);
    assert.deepStrictEqual(messages.map(({ command }) => command), [
      'addPlexPlaylistItem', 'addPlexNomination', 'addPlexNomination',
    ]);
    assert.deepStrictEqual(messages.map(({ payload }) => payload), [duplicate, ...distinctItems]);
  } else {
    assert.deepStrictEqual(playlistAdds.map(({ playlistKey }) => playlistKey), [
      'plex:server-a:123',
    ]);
    assert.deepStrictEqual(nominations.map(({ nominationKey }) => nominationKey), [
      'plex:server-b:123', 'plex:server-a:456',
    ]);
  }
  search.$destroy();
});

console.log('PASS duplicate nomination search checks');

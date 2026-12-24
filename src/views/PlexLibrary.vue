<template>
  <v-container
    :style="containerStyle"
    fluid
  >
    <v-row
      v-if="supportsLibrarySorting"
      align="center"
      class="mx-0"
    >
      <v-col cols="auto">
        <v-select
          :items="librarySortChoices"
          :value="librarySortPickerValue"
          item-text="title"
          item-value="key"
          label="Sort by"
          dense
          hide-details
          return-object
          @input="selectLibrarySort($event.key)"
        />
      </v-col>
      <v-col
        v-if="canToggleLibrarySortDirection"
        cols="auto"
      >
        <v-btn
          text
          :aria-label="`Sort direction: ${librarySortDescending ? 'descending' : 'ascending'}`"
          @click="toggleLibrarySortDirection"
        >
          {{ librarySortDescending ? 'Descending' : 'Ascending' }}
        </v-btn>
      </v-col>
    </v-row>

    <v-row
      v-if="IS_LIBRARY_LIST_VIEW"
      no-gutters
      class="ma-n3"
    >
      <v-col>
        <v-data-table
          fixed-header
          hide-default-footer
          :headers="librarySortColumns"
          :items="contents"
          :sort-by.sync="sortBy"
          :sort-desc.sync="sortDesc"
          :items-per-page.sync="itemsPerPage"
          :server-items-length="totalItems"
          :disable-sort="supportsLibrarySorting"
          :disable-pagination="supportsLibrarySorting"
          :hide-default-header="showLibraryTableHeader"
          :loading="childrenAbortController != null"
          item-key="ratingKey"
          :must-sort="true"
          style="cursor: pointer;"
          @click:row="onRowClick"
        >
          <template
            v-if="showLibraryTableHeader"
            #header
          >
            <thead>
              <tr>
                <th
                  v-for="column in librarySortColumns"
                  :key="column.value"
                  scope="col"
                  :aria-sort="libraryHeaderDirection(column)"
                >
                  <button
                    type="button"
                    @click="sortLibraryColumn(column)"
                  >
                    {{ column.text }}
                    <v-icon
                      v-if="libraryHeaderDirection(column)"
                      small
                      aria-hidden="true"
                    >
                      {{ librarySortDescending ? 'arrow_downward' : 'arrow_upward' }}
                    </v-icon>
                  </button>
                </th>
              </tr>
            </thead>
          </template>

          <template #[`item.duration`]="{ item }">
            {{ getDuration(item.duration) }}
          </template>

          <template #[`item.viewedLeafCount`]="{ item }">
            <span v-if="item.leafCount != null">
              {{ item.leafCount - (item.viewedLeafCount ?? 0) }} unplayed
            </span>
            <span v-else>—</span>
          </template>

          <template #[`item.viewOffset`]="{ item }">
            <span v-if="item.viewOffset && item.duration != null">
              {{ getDuration(item.duration - item.viewOffset) }} left
            </span>

            <v-chip
              v-else-if="!item.viewOffset"
              color="yellow"
              pill
              class="pa-2"
              style="height: auto;"
            />
          </template>
        </v-data-table>
      </v-col>
    </v-row>

    <v-row v-else>
      <v-col
        v-for="content in contents"
        :key="content.ratingKey"
        cols="4"
        sm="3"
        md="2"
        xl="1"
      >
        <PlexThumbnail
          :content="content"
          type="thumb"
          cols="4"
          sm="3"
          md="2"
          xl="1"
        />
      </v-col>
    </v-row>

    <v-alert
      v-if="supportsLibrarySorting && libraryPageFailed"
      type="error"
      text
    >
      Could not load library items.
      <v-btn
        text
        @click="fetchLibraryPage"
      >
        Retry
      </v-btn>
      <v-btn
        v-if="librarySort"
        text
        @click="selectLibrarySort('')"
      >
        Use library default
      </v-btn>
    </v-alert>
    <v-row
      v-if="showLoadSentinel"
      v-intersect="onIntersect"
    />
  </v-container>
</template>

<script>
import { mapActions, mapGetters, mapMutations } from 'vuex';
import { intervalToDuration } from 'date-fns';
import contentLink from '@/mixins/contentlink';
import {
  findLibrarySortForColumn, getPlexLibrarySorts, matchesLibrarySortColumn,
  movieSortColumns, showSortColumns, withLibrarySortFallbacks,
} from '@/utils/plexlibrarysort';

const pageNumber = (value) => {
  const number = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
  return Number.isSafeInteger(number) && number >= 0 ? number : null;
};

export default {
  name: 'PlexLibrary',

  components: {
    PlexThumbnail: () => import('@/components/PlexThumbnail.vue'),
  },

  mixins: [
    contentLink,
  ],

  props: {
    machineIdentifier: {
      type: String,
      required: true,
    },

    sectionId: {
      type: [String, Number],
      required: true,
    },
  },

  data: () => ({
    batchSize: 50,
    stopNewContent: false,
    contents: [],
    itemsPerPage: 0,
    sortBy: [],
    sortDesc: [],
    backgroundAbortController: null,
    childrenAbortController: null,
    libraryDetailsAbortController: null,
    libraryDetailsRequested: false,
    nativeLibrarySorts: null,
    librarySort: null,
    librarySortDescending: false,
    libraryOffset: 0,
    libraryTotal: null,
    libraryPageFailed: false,
    libraryPageKeys: new Set(),
  }),

  computed: {
    ...mapGetters('plexservers', [
      'GET_MEDIA_IMAGE_URL',
      'GET_PLEX_SERVER',
      'GET_SERVER_LIBRARY_SIZE',
    ]),

    ...mapGetters([
      'IS_LIBRARY_LIST_VIEW',
    ]),

    // This exists so we can watch if either of these change
    combinedKey() {
      return {
        machineIdentifier: this.machineIdentifier,
        sectionId: this.sectionId,
      };
    },

    // This exists so we can watch if the sort changes
    combinedSortKey() {
      return {
        sortBy: this.sortBy,
        sortDesc: this.sortDesc,
      };
    },

    containerStyle() {
      return this.IS_LIBRARY_LIST_VIEW
        ? {
          'max-width': 'none',
          padding: 0,
        }
        : null;
    },

    sortParam() {
      if (this.sortBy.length > 0 && this.sortDesc.length > 0) {
        const sortField = this.sortBy[0];
        const isDesc = this.sortDesc[0];

        const sortOption = isDesc
          ? ':desc'
          : '';

        return `${sortField}${sortOption}`;
      }

      return '';
    },

    library() {
      return this.GET_PLEX_SERVER(this.machineIdentifier)
        .libraries[this.sectionId.toString()];
    },

    supportsLibrarySorting() {
      return ['movie', 'show'].includes(this.library.type);
    },

    librarySortColumns() {
      if (this.library.type === 'movie') return movieSortColumns;
      if (this.library.type === 'show') return showSortColumns;
      return [];
    },

    showLibraryTableHeader() {
      return this.supportsLibrarySorting && !this.$vuetify.breakpoint.mobile;
    },

    librarySortOptions() {
      return withLibrarySortFallbacks(this.nativeLibrarySorts ?? [], this.librarySortColumns);
    },

    librarySortChoices() {
      return [{ key: '', title: 'Library default' }, ...this.librarySortOptions];
    },

    selectedLibrarySortOption() {
      if (!this.librarySort) return undefined;
      const exact = this.librarySortOptions.find(({ key }) => key === this.librarySort.key);
      const column = this.librarySortColumns
        .find((candidate) => matchesLibrarySortColumn(this.librarySort.key, candidate));
      return exact ?? (column && findLibrarySortForColumn(this.librarySortOptions, column));
    },

    canToggleLibrarySortDirection() {
      return Boolean(
        this.selectedLibrarySortOption && (this.selectedLibrarySortOption.descKey
          || this.librarySortDescending),
      );
    },

    librarySortPickerValue() {
      if (!this.librarySort) return this.librarySortChoices[0];
      const key = this.selectedLibrarySortOption?.key ?? this.librarySort.key;
      // Keep the effective expression until the user selects the advertised option again.
      return key === this.librarySort.key ? this.librarySort : {
        ...this.librarySort, key, legacyKey: this.librarySort.key,
      };
    },

    librarySortParam() {
      if (!this.librarySort) return '';
      return this.librarySortDescending ? this.librarySort.descKey : this.librarySort.key;
    },

    showLoadSentinel() {
      if (this.stopNewContent) return false;
      return !this.supportsLibrarySorting
        || (!this.libraryPageFailed && !this.childrenAbortController);
    },

    totalItems() {
      if (this.supportsLibrarySorting && this.libraryTotal !== null) return this.libraryTotal;
      return this.GET_SERVER_LIBRARY_SIZE({
        machineIdentifier: this.machineIdentifier,
        sectionId: this.sectionId,
      });
    },
  },

  watch: {
    combinedKey: {
      handler() {
        this.abortChildrenRequests();
        this.abortLibraryDetails();
        this.libraryDetailsRequested = false;
        this.nativeLibrarySorts = null;
        this.librarySort = null;
        this.librarySortDescending = false;
        this.stopNewContent = false;
        this.contents = [];
        this.itemsPerPage = 0;
        this.setupCrumbs();
        if (this.supportsLibrarySorting) {
          this.resetLibraryPages();
          if (!this.totalItems) {
            this.abortBackgroundRequests();
            return undefined;
          }
        }
        return this.fetchRandomBackground();
      },
      immediate: true,
    },

    combinedSortKey: {
      handler() {
        return this.supportsLibrarySorting ? undefined : this.onSortChange();
      },
      deep: true,
    },

    IS_LIBRARY_LIST_VIEW() {
      if (this.supportsLibrarySorting) return;
      this.stopNewContent = false;
      this.contents = [];
      this.itemsPerPage = 0;
      this.sortBy = [];
      this.sortDesc = [];
      this.abortChildrenRequests();
    },
  },

  beforeDestroy() {
    this.abortBackgroundRequests();
    this.abortChildrenRequests();
    this.abortLibraryDetails();
  },

  methods: {
    ...mapActions('plexservers', [
      'FETCH_LIBRARY_CONTENTS',
      'FETCH_LIBRARY_PAGE',
      'FETCH_LIBRARY_DETAILS',
      'FETCH_AND_SET_RANDOM_BACKGROUND_IMAGE',
    ]),

    ...mapMutations([
      'SET_ACTIVE_METADATA',
    ]),

    getDuration(end) {
      if (end == null) return '—';
      const duration = intervalToDuration({ start: 0, end });

      const hourPart = duration.hours > 0
        ? `${duration.hours} hr`
        : null;

      const minutePart = duration.minutes > 0
        ? `${duration.minutes} min`
        : null;

      const parts = [
        hourPart,
        minutePart,
      ];

      return parts.filter((part) => part).join(' ');
    },

    setupCrumbs() {
      this.SET_ACTIVE_METADATA({
        machineIdentifier: this.machineIdentifier,
        librarySectionID: this.sectionId,
        librarySectionTitle: this.library.title,
      });
    },

    async onIntersect(entries, observer, isIntersecting) {
      if (isIntersecting && !this.childrenAbortController) {
        if (this.supportsLibrarySorting) {
          await this.fetchLibraryPage();
        } else {
          await this.fetchMoreContent();
        }
      }
    },

    onRowClick(item) {
      this.$router.push(this.contentLink(item));
    },

    abortBackgroundRequests() {
      if (this.backgroundAbortController) {
        // Cancel outstanding request
        this.backgroundAbortController.abort();
        this.backgroundAbortController = null;
      }
    },

    abortChildrenRequests() {
      if (this.childrenAbortController) {
        // Cancel outstanding request
        this.childrenAbortController.abort();
        this.childrenAbortController = null;
      }
    },

    libraryHeaderDirection(column) {
      if (!matchesLibrarySortColumn(this.selectedLibrarySortOption?.key, column)) return undefined;
      return this.librarySortDescending ? 'descending' : 'ascending';
    },

    sortLibraryColumn(column) {
      if (this.libraryHeaderDirection(column)) {
        this.toggleLibrarySortDirection();
      } else {
        this.selectLibrarySort(findLibrarySortForColumn(this.librarySortOptions, column).key);
      }
    },

    toggleLibrarySortDirection() {
      const sort = this.selectedLibrarySortOption;
      if (sort) this.setLibrarySort(sort, !this.librarySortDescending);
    },

    selectLibrarySort(key) {
      const sort = this.librarySortOptions.find((option) => option.key === key);
      if ((sort ?? null) === this.librarySort) return;
      this.setLibrarySort(sort ?? null, sort?.defaultDescending);
    },

    setLibrarySort(sort, descending) {
      const previousSort = this.librarySortParam;
      this.librarySort = sort;
      this.librarySortDescending = Boolean(sort?.descKey && descending);
      if (this.librarySortParam !== previousSort) {
        this.resetLibraryPages();
      }
    },

    resetLibraryPages() {
      this.abortChildrenRequests();
      this.stopNewContent = false;
      this.contents = [];
      this.libraryOffset = 0;
      this.libraryTotal = null;
      this.libraryPageFailed = false;
      this.libraryPageKeys.clear();
      return this.fetchLibraryPage();
    },

    abortLibraryDetails() {
      this.libraryDetailsAbortController?.abort();
      this.libraryDetailsAbortController = null;
    },

    isCurrentSortableLibrary({ machineIdentifier, sectionId }) {
      return machineIdentifier === this.machineIdentifier && sectionId === this.sectionId
        && this.supportsLibrarySorting;
    },

    async discoverLibrarySorts(page, library) {
      if (this.nativeLibrarySorts !== null) return;
      const mediaContext = this.library.type;
      const sorts = getPlexLibrarySorts(page, mediaContext);
      if (sorts.length) {
        this.abortLibraryDetails();
        this.nativeLibrarySorts = sorts;
        return;
      }
      if (this.libraryDetailsRequested) return;

      const controller = new AbortController();
      this.libraryDetailsRequested = true;
      this.libraryDetailsAbortController = controller;
      let fallback = [];
      try {
        const details = await this.FETCH_LIBRARY_DETAILS({ ...library, signal: controller.signal });
        fallback = getPlexLibrarySorts(details, mediaContext);
      } catch {
        // Paging and compatibility sorts remain available if discovery fails.
      }
      if (this.libraryDetailsAbortController === controller
        && this.isCurrentSortableLibrary(library)) {
        if (fallback.length) this.nativeLibrarySorts = fallback;
        this.libraryDetailsAbortController = null;
      }
    },

    appendLibraryPage(page, start) {
      const { Metadata } = page;
      const total = pageNumber(page.totalSize) ?? this.libraryTotal;
      const offset = pageNumber(page.offset) ?? start;
      const next = start + Metadata.length;

      if (!Metadata.length && ((total !== null && start < total) || pageNumber(page.size) > 0)) {
        if (offset === start) this.libraryTotal = total;
        this.libraryPageFailed = true;
        return;
      }

      if (Metadata.length) {
        const pageKey = JSON.stringify(Metadata.map(({ ratingKey }) => String(ratingKey)));
        if (offset !== start || this.libraryPageKeys.has(pageKey)) {
          this.libraryPageFailed = true;
          return;
        }
        this.libraryPageKeys.add(pageKey);
        this.contents.push(...Metadata);
      }
      this.libraryOffset = next;
      this.libraryTotal = total;
      this.stopNewContent = !Metadata.length || (total !== null && next >= total);
    },

    async fetchLibraryPage() {
      if (this.childrenAbortController || this.stopNewContent) return;
      const library = this.combinedKey;
      const start = this.libraryOffset;
      const controller = new AbortController();
      this.childrenAbortController = controller;
      this.libraryPageFailed = false;
      const isCurrentRequest = () => this.childrenAbortController === controller
        && this.isCurrentSortableLibrary(library);

      try {
        const page = await this.FETCH_LIBRARY_PAGE({
          ...library,
          start,
          size: this.batchSize,
          sort: this.librarySortParam,
          signal: controller.signal,
        });
        if (isCurrentRequest()) {
          this.appendLibraryPage(page, start);
          if (start === 0 && !this.libraryPageFailed) this.discoverLibrarySorts(page, library);
        }
      } catch {
        if (isCurrentRequest()) this.libraryPageFailed = true;
      } finally {
        if (isCurrentRequest()) this.childrenAbortController = null;
      }
    },

    async onSortChange() {
      this.abortChildrenRequests();

      this.stopNewContent = false;
      // Reset items
      this.contents = [];
      this.itemsPerPage = 0;
      await this.fetchMoreContent();
    },

    async fetchMoreContentCriticalSection(signal) {
      const results = await this.FETCH_LIBRARY_CONTENTS({
        machineIdentifier: this.machineIdentifier,
        sectionId: this.sectionId,
        start: this.itemsPerPage,
        size: this.batchSize,
        sort: this.sortParam,
        signal,
      });

      if (signal.aborted) return;

      results.forEach((result) => {
        this.contents.push(result);
      });

      this.itemsPerPage += results.length;

      if (results.length < this.batchSize) {
        this.stopNewContent = true;
      }
    },

    async fetchMoreContent() {
      this.abortChildrenRequests();

      if (this.stopNewContent) {
        return;
      }

      const controller = new AbortController();
      this.childrenAbortController = controller;

      try {
        await this.fetchMoreContentCriticalSection(controller.signal);
        if (this.childrenAbortController === controller) this.childrenAbortController = null;
      } catch (e) {
        if (!controller.signal.aborted) {
          throw e;
        }
      }
    },

    async fetchRandomBackgroundCriticalSection(signal) {
      await this.FETCH_AND_SET_RANDOM_BACKGROUND_IMAGE({
        machineIdentifier: this.machineIdentifier,
        sectionId: this.sectionId,
        signal,
      });
    },

    async fetchRandomBackground() {
      this.abortBackgroundRequests();

      const controller = new AbortController();
      this.backgroundAbortController = controller;

      try {
        await this.fetchRandomBackgroundCriticalSection(controller.signal);
        this.backgroundAbortController = null;
      } catch (e) {
        if (!controller.signal.aborted) {
          throw e;
        }
      }
    },
  },
};
</script>

<style scoped>
.v-data-table--fixed-header /deep/ > .v-data-table__wrapper > table > thead > tr > th {
  top: -12px;
}

.v-data-table /deep/ .v-data-table__wrapper {
  overflow: unset;
}
</style>

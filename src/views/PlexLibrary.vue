<template>
  <v-container
    :style="containerStyle"
    fluid
  >
    <v-row
      v-if="isMovieLibrary"
      align="center"
      class="mx-0"
    >
      <v-col cols="auto">
        <v-select
          :items="movieSortChoices"
          :value="movieSortPickerValue"
          item-text="title"
          item-value="key"
          label="Sort by"
          dense
          hide-details
          return-object
          @input="selectMovieSort($event.key)"
        />
      </v-col>
      <v-col
        v-if="selectedMovieSortOption && (selectedMovieSortOption.descKey || movieSortDescending)"
        cols="auto"
      >
        <v-btn
          text
          :aria-label="`Sort direction: ${movieSortDescending ? 'descending' : 'ascending'}`"
          @click="toggleMovieSortDirection"
        >
          {{ movieSortDescending ? 'Descending' : 'Ascending' }}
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
          :headers="headers[library.type]"
          :items="contents"
          :sort-by.sync="sortBy"
          :sort-desc.sync="sortDesc"
          :items-per-page.sync="itemsPerPage"
          :server-items-length="totalItems"
          :disable-sort="isMovieLibrary"
          :disable-pagination="isMovieLibrary"
          :hide-default-header="showMovieTableHeader"
          :loading="childrenAbortController != null"
          item-key="ratingKey"
          :must-sort="true"
          style="cursor: pointer;"
          @click:row="onRowClick"
        >
          <template
            v-if="showMovieTableHeader"
            #header
          >
            <thead>
              <tr>
                <th
                  v-for="column in headers.movie"
                  :key="column.value"
                  scope="col"
                  :aria-sort="movieHeaderDirection(column)"
                >
                  <button
                    type="button"
                    @click="sortMovieColumn(column)"
                  >
                    {{ column.text }}
                    <v-icon
                      v-if="movieHeaderDirection(column)"
                      small
                      aria-hidden="true"
                    >
                      {{ movieSortDescending ? 'arrow_downward' : 'arrow_upward' }}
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
            {{ item.leafCount - item.viewedLeafCount }} unplayed
          </template>

          <template #[`item.viewOffset`]="{ item }">
            <span v-if="item.viewOffset">
              {{ getDuration(item.duration - item.viewOffset) }} left
            </span>

            <v-chip
              v-else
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
      v-if="isMovieLibrary && moviePageFailed"
      type="error"
      text
    >
      Could not load movies.
      <v-btn
        text
        @click="fetchMoviePage"
      >
        Retry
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
import { getPlexMovieSorts, movieSortColumns, withMovieSortFallbacks } from '@/utils/plexmoviesort';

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
    movieDetailsAbortController: null,
    movieDetailsRequested: false,
    nativeMovieSorts: null,
    movieSort: null,
    movieSortDescending: false,
    movieOffset: 0,
    movieTotal: null,
    moviePageFailed: false,
    moviePageKeys: new Set(),

    headers: {
      show: [
        { text: 'Title', value: 'title' },
        { text: 'Year', value: 'year' },
        { text: 'Unplayed', value: 'viewedLeafCount' },
      ],

      movie: movieSortColumns,
    },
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
        const sortField = this.sortBy[0] === 'viewedLeafCount'
          ? 'unviewedLeafCount'
          : this.sortBy[0];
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

    isMovieLibrary() {
      return this.library.type === 'movie';
    },

    showMovieTableHeader() {
      return this.isMovieLibrary && !this.$vuetify.breakpoint.mobile;
    },

    movieSortOptions() {
      return withMovieSortFallbacks(this.nativeMovieSorts ?? []);
    },

    movieSortChoices() {
      return [{ key: '', title: 'Library default' }, ...this.movieSortOptions];
    },

    selectedMovieSortOption() {
      if (!this.movieSort) return undefined;
      const exact = this.movieSortOptions.find(({ key }) => key === this.movieSort.key);
      const column = movieSortColumns.find(({ sortKeys }) => sortKeys.includes(this.movieSort.key));
      return exact ?? (column && this.movieSortForColumn(column));
    },

    movieSortPickerValue() {
      if (!this.movieSort) return this.movieSortChoices[0];
      const key = this.selectedMovieSortOption?.key ?? this.movieSort.key;
      // Keep the effective expression until the user selects the advertised option again.
      return key === this.movieSort.key ? this.movieSort : {
        ...this.movieSort, key, legacyKey: this.movieSort.key,
      };
    },

    movieSortParam() {
      if (!this.movieSort) return '';
      return this.movieSortDescending ? this.movieSort.descKey : this.movieSort.key;
    },

    showLoadSentinel() {
      return !this.stopNewContent
        && (!this.isMovieLibrary || (!this.moviePageFailed && !this.childrenAbortController));
    },

    totalItems() {
      if (this.isMovieLibrary && this.movieTotal !== null) return this.movieTotal;
      return this.GET_SERVER_LIBRARY_SIZE({
        machineIdentifier: this.machineIdentifier,
        sectionId: this.sectionId,
      });
    },
  },

  watch: {
    combinedKey: {
      handler(keys, previousLibrary) {
        this.abortChildrenRequests();
        this.abortMovieDetails();
        this.movieDetailsRequested = false;
        this.nativeMovieSorts = null;
        this.movieSort = null;
        this.movieSortDescending = false;
        this.stopNewContent = false;
        this.contents = [];
        this.itemsPerPage = 0;
        this.setupCrumbs();
        if (this.isMovieLibrary) {
          this.resetMoviePages();
          if (!this.totalItems) {
            this.abortBackgroundRequests();
            return undefined;
          }
        } else if (previousLibrary && this.library.type === 'show') {
          // A reused, still-visible sentinel does not emit a fresh intersection.
          this.fetchMoreContent();
        }
        return this.fetchRandomBackground();
      },
      immediate: true,
    },

    combinedSortKey: {
      handler() {
        return this.isMovieLibrary ? undefined : this.onSortChange();
      },
      deep: true,
    },

    IS_LIBRARY_LIST_VIEW() {
      if (this.isMovieLibrary) return;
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
    this.abortMovieDetails();
  },

  methods: {
    ...mapActions('plexservers', [
      'FETCH_LIBRARY_CONTENTS',
      'FETCH_MOVIE_LIBRARY_PAGE',
      'FETCH_LIBRARY_DETAILS',
      'FETCH_AND_SET_RANDOM_BACKGROUND_IMAGE',
    ]),

    ...mapMutations([
      'SET_ACTIVE_METADATA',
    ]),

    getDuration(end) {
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
        if (this.isMovieLibrary) {
          await this.fetchMoviePage();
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

    movieHeaderDirection({ sortKeys }) {
      if (!sortKeys.includes(this.selectedMovieSortOption?.key)) return undefined;
      return this.movieSortDescending ? 'descending' : 'ascending';
    },

    movieSortForColumn({ sortKeys }) {
      return sortKeys.map((key) => this.movieSortOptions.find((option) => option.key === key))
        .find(Boolean);
    },

    sortMovieColumn(column) {
      if (this.movieHeaderDirection(column)) {
        this.toggleMovieSortDirection();
      } else {
        this.selectMovieSort(this.movieSortForColumn(column).key);
      }
    },

    toggleMovieSortDirection() {
      const sort = this.selectedMovieSortOption;
      if (sort) this.setMovieSort(sort, !this.movieSortDescending);
    },

    selectMovieSort(key) {
      const sort = this.movieSortOptions.find((option) => option.key === key);
      if ((sort ?? null) === this.movieSort) return;
      this.setMovieSort(sort ?? null, sort?.defaultDescending);
    },

    setMovieSort(sort, descending) {
      const previousSort = this.movieSortParam;
      this.movieSort = sort;
      this.movieSortDescending = Boolean(sort?.descKey && descending);
      if (this.movieSortParam !== previousSort) {
        this.resetMoviePages();
      }
    },

    resetMoviePages() {
      this.abortChildrenRequests();
      this.stopNewContent = false;
      this.contents = [];
      this.movieOffset = 0;
      this.movieTotal = null;
      this.moviePageFailed = false;
      this.moviePageKeys.clear();
      return this.fetchMoviePage();
    },

    abortMovieDetails() {
      this.movieDetailsAbortController?.abort();
      this.movieDetailsAbortController = null;
    },

    isCurrentMovieLibrary({ machineIdentifier, sectionId }) {
      return machineIdentifier === this.machineIdentifier && sectionId === this.sectionId
        && this.isMovieLibrary;
    },

    async discoverMovieSorts(page, library) {
      if (this.nativeMovieSorts !== null) return;
      const sorts = getPlexMovieSorts(page);
      if (sorts.length) {
        this.abortMovieDetails();
        this.nativeMovieSorts = sorts;
        return;
      }
      if (this.movieDetailsRequested) return;

      const controller = new AbortController();
      this.movieDetailsRequested = true;
      this.movieDetailsAbortController = controller;
      let fallback = [];
      try {
        const details = await this.FETCH_LIBRARY_DETAILS({ ...library, signal: controller.signal });
        fallback = getPlexMovieSorts(details);
      } catch {
        // Movie pages and compatibility sorts remain available if discovery fails.
      }
      if (this.movieDetailsAbortController === controller && this.isCurrentMovieLibrary(library)) {
        if (fallback.length) this.nativeMovieSorts = fallback;
        this.movieDetailsAbortController = null;
      }
    },

    appendMoviePage(page, start) {
      const { Metadata } = page;
      const total = pageNumber(page.totalSize) ?? this.movieTotal;
      const offset = pageNumber(page.offset) ?? start;
      const next = start + Metadata.length;

      if (!Metadata.length && ((total !== null && start < total) || pageNumber(page.size) > 0)) {
        if (offset === start) this.movieTotal = total;
        this.moviePageFailed = true;
        return;
      }

      if (Metadata.length) {
        const pageKey = JSON.stringify(Metadata.map(({ ratingKey }) => String(ratingKey)));
        if (offset !== start || this.moviePageKeys.has(pageKey)) {
          this.moviePageFailed = true;
          return;
        }
        this.moviePageKeys.add(pageKey);
        this.contents.push(...Metadata);
      }
      this.movieOffset = next;
      this.movieTotal = total;
      this.stopNewContent = !Metadata.length || (total !== null && next >= total);
    },

    async fetchMoviePage() {
      if (this.childrenAbortController || this.stopNewContent) return;
      const library = this.combinedKey;
      const start = this.movieOffset;
      const controller = new AbortController();
      this.childrenAbortController = controller;
      this.moviePageFailed = false;
      const isCurrentRequest = () => this.childrenAbortController === controller
        && this.isCurrentMovieLibrary(library);

      try {
        const page = await this.FETCH_MOVIE_LIBRARY_PAGE({
          ...library,
          start,
          size: this.batchSize,
          sort: this.movieSortParam,
          signal: controller.signal,
        });
        if (isCurrentRequest()) {
          this.appendMoviePage(page, start);
          if (start === 0 && !this.moviePageFailed) this.discoverMovieSorts(page, library);
        }
      } catch {
        if (isCurrentRequest()) this.moviePageFailed = true;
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

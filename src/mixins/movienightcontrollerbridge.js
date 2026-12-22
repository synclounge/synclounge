import {
  createMovieNightControllerChannel,
  movieNightControllerMessageSource,
  postMovieNightControllerMessage,
} from '@/utils/movienightcontrollerchannel';
import { toPlexRoomNomination, toPlexRoomPlaylistItem } from '@/utils/plexroomitem';

export default {
  data: () => ({
    movieNightControllerChannel: null,
  }),

  computed: {
    isMovieNightControllerWindow() {
      return this.$route.query.controller === '1';
    },

    movieNightControllerRoom() {
      return this.$route.params.room || this.$store.getters['synclounge/GET_ROOM'];
    },

    isMovieNightControllerParticipant() {
      return !this.isMovieNightControllerWindow
        && this.$store.getters['synclounge/IS_IN_ROOM'];
    },

    canReceiveMovieNightControllerCommands() {
      return this.isMovieNightControllerParticipant
        && this.$store.getters['synclounge/AM_I_HOST'];
    },

    movieNightControllerStatus() {
      if (this.canReceiveMovieNightControllerCommands) {
        return {
          active: true,
          reason: null,
          message: null,
        };
      }

      return {
        active: false,
        reason: 'not_host',
        message: [
          'Host control moved to another participant.',
          'This Host Controller is no longer connected to the active host',
          'and cannot control the room. You can close this window.',
        ].join(' '),
      };
    },

    shouldUseMovieNightControllerChannel() {
      return Boolean(this.movieNightControllerRoom)
        && (this.isMovieNightControllerWindow || this.isMovieNightControllerParticipant);
    },

    movieNightControllerNominations() {
      return this.$store.getters['movienight/GET_NOMINATIONS'];
    },

    movieNightControllerPlaylist() {
      return this.$store.getters['movienight/GET_PLAYLIST'];
    },

    movieNightControllerPlaylistVisibility() {
      return this.$store.getters['movienight/GET_PLAYLIST_VISIBILITY'];
    },

    movieNightControllerPlaylistAutoPlay() {
      return this.$store.getters['movienight/GET_PLAYLIST_AUTO_PLAY'];
    },

    movieNightControllerActivePlaylistItem() {
      return this.$store.getters['movienight/GET_ACTIVE_PLAYLIST_ITEM'];
    },

    movieNightControllerActivePoll() {
      return this.$store.getters['movienight/GET_ACTIVE_POLL'];
    },
  },

  watch: {
    shouldUseMovieNightControllerChannel() {
      this.resetMovieNightControllerChannel();
    },

    movieNightControllerRoom() {
      this.resetMovieNightControllerChannel();
    },

    canReceiveMovieNightControllerCommands() {
      this.broadcastMovieNightControllerState();
    },

    movieNightControllerNominations: {
      deep: true,
      handler() {
        this.broadcastMovieNightControllerState();
      },
    },

    movieNightControllerPlaylist: {
      deep: true,
      handler() {
        this.broadcastMovieNightControllerState();
      },
    },

    movieNightControllerPlaylistVisibility() {
      this.broadcastMovieNightControllerState();
    },

    movieNightControllerPlaylistAutoPlay() {
      this.broadcastMovieNightControllerState();
    },

    movieNightControllerActivePlaylistItem() {
      this.broadcastMovieNightControllerState();
    },

    movieNightControllerActivePoll: {
      deep: true,
      handler() {
        this.broadcastMovieNightControllerState();
      },
    },
  },

  mounted() {
    this.resetMovieNightControllerChannel();
  },

  beforeDestroy() {
    this.closeMovieNightControllerChannel();
  },

  methods: {
    resetMovieNightControllerChannel() {
      this.closeMovieNightControllerChannel();

      if (!this.shouldUseMovieNightControllerChannel) {
        return;
      }

      this.movieNightControllerChannel = createMovieNightControllerChannel(
        this.movieNightControllerRoom,
      );

      if (!this.movieNightControllerChannel) {
        return;
      }

      this.movieNightControllerChannel.addEventListener(
        'message',
        this.handleMovieNightControllerMessage,
      );

      if (this.isMovieNightControllerWindow) {
        postMovieNightControllerMessage({
          room: this.movieNightControllerRoom,
          type: 'stateRequest',
        });
      } else {
        this.broadcastMovieNightControllerState();
      }
    },

    closeMovieNightControllerChannel() {
      if (!this.movieNightControllerChannel) {
        return;
      }

      this.movieNightControllerChannel.removeEventListener(
        'message',
        this.handleMovieNightControllerMessage,
      );
      this.movieNightControllerChannel.close();
      this.movieNightControllerChannel = null;
    },

    handleMovieNightControllerMessage(event) {
      const message = event.data || {};

      if (message.source !== movieNightControllerMessageSource) {
        return;
      }

      if (this.isMovieNightControllerWindow) {
        this.handleMovieNightControllerStateMessage(message);
        return;
      }

      this.handleMovieNightControllerHostMessage(message);
    },

    handleMovieNightControllerStateMessage({ type, payload }) {
      if (type !== 'movieNightState') {
        return;
      }

      this.$store.commit('movienight/SET_MOVIENIGHT_STATE', payload);
    },

    async handleMovieNightControllerHostMessage(message) {
      if (message.type === 'stateRequest') {
        this.broadcastMovieNightControllerState();
        return;
      }

      if (message.type !== 'command') {
        return;
      }

      if (!this.canReceiveMovieNightControllerCommands) {
        return;
      }

      switch (message.command) {
        case 'addPlexNomination':
          this.$store.dispatch('movienight/ADD_NOMINATION', toPlexRoomNomination(message.payload));
          break;

        case 'addPlexPlaylistItem':
          this.$store.dispatch(
            'movienight/ADD_PLAYLIST_ITEM',
            toPlexRoomPlaylistItem(message.payload),
          );
          break;

        case 'removeNomination':
          this.$store.dispatch('movienight/REMOVE_NOMINATION', message.payload.id);
          break;

        case 'removePlaylistItem':
          this.$store.dispatch('movienight/REMOVE_PLAYLIST_ITEM', message.payload.id);
          break;

        case 'movePlaylistItemUp':
          this.$store.dispatch('movienight/MOVE_PLAYLIST_ITEM_UP', message.payload.id);
          break;

        case 'movePlaylistItemDown':
          this.$store.dispatch('movienight/MOVE_PLAYLIST_ITEM_DOWN', message.payload.id);
          break;

        case 'clearPlaylist':
          this.$store.dispatch('movienight/CLEAR_PLAYLIST');
          break;

        case 'setPlaylistVisibility':
          this.$store.dispatch('movienight/SET_PLAYLIST_VISIBILITY', message.payload.visibility);
          break;

        case 'setPlaylistAutoPlay':
          this.$store.dispatch(
            'movienight/SET_PLAYLIST_AUTO_PLAY',
            message.payload.playlistAutoPlay,
          );
          break;

        case 'startPlaylist':
          await this.$store.dispatch('movienight/START_PLAYLIST');
          break;

        case 'stopPlaylist':
          await this.$store.dispatch('movienight/STOP_PLAYLIST');
          break;

        case 'startApprovalPollFromNominations':
          this.$store.dispatch('movienight/START_APPROVAL_POLL_FROM_NOMINATIONS');
          break;

        case 'closePoll':
          this.$store.dispatch('movienight/CLOSE_POLL');
          break;

        case 'startPollRunoff':
          this.$store.dispatch('movienight/START_POLL_RUNOFF', message.payload.limit);
          break;

        case 'clearPoll':
          this.$store.dispatch('movienight/CLEAR_POLL');
          break;

        case 'playPlaylistItem':
          await this.playMovieNightControllerPlaylistItem(message.payload.item);
          break;

        case 'playAndRemovePlaylistItem':
          await this.playMovieNightControllerPlaylistItem(message.payload.item);
          this.$store.dispatch('movienight/REMOVE_PLAYLIST_ITEM', message.payload.item.id);
          break;

        default:
          break;
      }
    },

    async playMovieNightControllerPlaylistItem(item) {
      await this.$store.dispatch('movienight/SET_ACTIVE_PLAYLIST_ITEM', item);

      const metadata = await this.$store.dispatch('plexservers/FETCH_PLEX_METADATA', {
        ratingKey: item.ratingKey,
        machineIdentifier: item.machineIdentifier,
      });

      await this.$store.dispatch('plexclients/PLAY_MEDIA', {
        metadata,
        mediaIndex: 0,
        machineIdentifier: metadata.machineIdentifier,
        offset: 0,
        userInitiated: true,
      });
    },

    broadcastMovieNightControllerState() {
      if (!this.movieNightControllerChannel || this.isMovieNightControllerWindow) {
        return;
      }

      this.movieNightControllerChannel.postMessage({
        source: movieNightControllerMessageSource,
        type: 'movieNightState',
        payload: {
          nominations: this.movieNightControllerNominations,
          playlist: this.movieNightControllerPlaylist,
          playlistVisibility: this.movieNightControllerPlaylistVisibility,
          playlistAutoPlay: this.movieNightControllerPlaylistAutoPlay,
          activePlaylistItem: this.movieNightControllerActivePlaylistItem,
          activePoll: this.movieNightControllerActivePoll,
          controllerStatus: this.movieNightControllerStatus,
        },
      });
    },
  },
};

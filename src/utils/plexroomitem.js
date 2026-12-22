export const getPlexRoomItemKey = ({ machineIdentifier, ratingKey }) => (
  machineIdentifier && ratingKey
    ? `plex:${machineIdentifier}:${ratingKey}`
    : null
);

const getPlexTitlePayload = (content) => ({
  title: content.title,
  year: content.year,
  type: content.type,
  ratingKey: content.ratingKey,
  key: content.key,
  machineIdentifier: content.machineIdentifier,
  thumb: content.thumb,
  art: content.art,
  duration: content.duration,
});

export const toPlexRoomNomination = (content) => ({
  source: 'plex',
  nominationKey: getPlexRoomItemKey(content),
  ...getPlexTitlePayload(content),
});

export const toPlexRoomPlaylistItem = (content) => ({
  source: 'plex',
  playlistKey: getPlexRoomItemKey(content),
  ...getPlexTitlePayload(content),
});

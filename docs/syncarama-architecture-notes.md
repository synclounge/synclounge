# Sync-A-Rama Architecture Notes

These notes describe the current SyncLounge architecture as observed in the Sync-A-Rama fork.

## Runtime responsibilities

The app server handles:
- Serving the built Vue app from dist
- Serving runtime config from /config.json
- Running the SyncLounge socket.io room server
- Serving /health

The browser/client handles:
- Plex authentication
- Plex server discovery
- Plex library browsing
- Plex metadata requests
- Plex client/player control
- Web player state

Plex requests are made directly from the browser to the chosen Plex server connection URI.

## Runtime config

Runtime config comes from config/defaults.js and is served at /config.json.

Operator-facing branding can be customized through runtime config with `branding_name` and `branding_image_url`. The app falls back to the current bundled legacy branding asset and name when those values are unset.

## Main client-side files

Socket wrapper:
- src/socket.js

Room/socket Vuex module:
- src/store/modules/synclounge/actions.js
- src/store/modules/synclounge/eventhandlers.js
- src/store/modules/synclounge/state.js
- src/store/modules/synclounge/getters.js
- src/store/modules/synclounge/mutations.js

Main room join flow:
1. SET_AND_CONNECT_AND_JOIN_ROOM
2. CONNECT_AND_JOIN_ROOM
3. ESTABLISH_SOCKET_CONNECTION
4. JOIN_ROOM_AND_INIT
5. JOIN_ROOM

During room join, the client gathers Plex player data through:
- plexclients/FETCH_JOIN_PLAYER_DATA

After joining, the client starts the Plex client poller and syncs media/player state.

## Client-side socket events

Socket event registration is centralized in:
- src/store/modules/synclounge/actions.js

The relevant action is:
- ADD_EVENT_HANDLERS

Current handled events include:
- userJoined
- userLeft
- newHost
- newMessage
- slPing
- playerStateUpdate
- mediaUpdate
- syncFlexibilityUpdate
- setPartyPausingEnabled
- setAutoHostEnabled
- partyPause
- disconnect
- connect
- kicked

## Plex library browsing

[`PlexLibrary.vue`](../src/views/PlexLibrary.vue) uses `FETCH_LIBRARY_PAGE`
for movie and top-level show browsing. Other Videos sections reported as
`movie` take the same path. `FETCH_LIBRARY_CONTENTS` provides the array
contract for other browsing and random artwork. Both actions use
`FETCH_LIBRARY_ALL` to call `/library/sections/{sectionId}/all` through
`FETCH_PLEX_SERVER`, which calls Plex directly using the selected server
connection. See the [Plex server actions](../src/store/modules/plexservers/actions.js).

Sort discovery reads descriptors for the active media context from the
ordinary first page. When that page has no usable descriptors for the context,
the view can request section details with
`includeDetails=1` once for that library context. A later first page can supply
native options if discovery failed. The
[Plex library sort helper](../src/utils/plexlibrarysort.js) translates
descriptors for the shared controls and supplies movie or show compatibility
options where needed. The view keeps the effective sort expression until the
viewer changes sorting.

Plex orders the results before paging, and each page request uses the same
effective expression. The view retains Plex's pagination metadata, lets
viewers retry a failed page at the same offset or return to Library default,
and cancels or ignores superseded responses on sort or library changes. A reused
view starts the replacement section request directly.

The [sorting regression checks](../scripts/check-native-library-sorting.js)
cover descriptor discovery and fallback, layout continuity, pagination and
retry, stale responses, mobile table labels, and room and controller navigation.

## Plex room-item adapter

Media Backend Abstraction 01 introduced a pure adapter in
[`src/utils/plexroomitem.js`](../src/utils/plexroomitem.js). It centralizes
the legacy `plex:<machineIdentifier>:<ratingKey>` identity and projects Plex
metadata into nomination and playlist payloads. Plex-facing callers adapt
items before calling the provider-independent Vuex actions `ADD_NOMINATION`
and `ADD_PLAYLIST_ITEM`. Those actions emit the existing room events when the
client is in a room with an active socket connection and commit locally otherwise.

The detached Host Controller continues to send the existing `addPlexNomination`
and `addPlexPlaylistItem` commands over the room-scoped BroadcastChannel. The
paired main host/player window checks current host eligibility before adapting
the Plex payload and submitting it. Server-side room authorization remains
authoritative. The controller remains outside room membership and host
eligibility, and losing host control makes the old controller inactive.

The [adapter regression checks](../scripts/check-plex-room-item-adapter.js)
cover legacy identity and payload behavior, media eligibility by entry point,
playlist promotion, local and socket submission, controller message shape,
and rejection of stale controller commands. The
[nomination search checks](../scripts/check-nomination-search.js) cover
duplicate search submissions. Playback, authentication, browsing, and the
existing Plex room payload schema remain Plex-specific.

## Shared-library access and fallback matching

Media-server access is established outside Sync-A-Rama. Plex servers and libraries must already be shared with participants through Plex's account and library-sharing system before a session begins. Future Jellyfin and Emby support should preserve the same boundary by relying on each backend's existing permission model.

Participants may have access to multiple pre-shared servers and libraries. Each selected Plex item identifies an originating server and item through `machineIdentifier` and `ratingKey`. Supported playback assumes that each participant can access that originating source.

The inherited `FIND_BEST_MEDIA_MATCH` path first tries the exact item on the originating server. If that source is unavailable, it searches other unblocked Plex servers already available to the participant and chooses a heuristic match using title, parent title, grandparent title, and media type.

That fallback has no documented confidence threshold, dedicated regression coverage, or established reliability in group use. Treat it as an unsupported best-effort safety net, not as part of the supported playback architecture.

Future backend work should not assume that every participant routinely supplies an independent backend. Supporting Plex, Jellyfin, and Emby primarily means supporting pre-shared sources through each backend's normal access model.

## Server-side socket implementation

The current socket server is maintained in the vendored `packages/syncloungeserver` package.

Important source files:
- packages/syncloungeserver/src/socketserver/index.js
- packages/syncloungeserver/src/socketserver/actions.js
- packages/syncloungeserver/src/socketserver/handlers.js
- packages/syncloungeserver/src/socketserver/state.js

Generated server build output is committed under `packages/syncloungeserver/dist`. When server source changes, update and commit the matching generated files. Do not edit `node_modules` directly for project changes.

Current server-side socket events include:
- join
- slPong
- playerStateUpdate
- mediaUpdate
- syncFlexibilityUpdate
- transferHost
- sendMessage
- setPartyPausingEnabled
- setAutoHostEnabled
- partyPause
- disconnect
- kick

## Server-side room state

Server-side state currently uses in-memory Maps:
- rooms
- socketRoomId
- socketLatencyData

A room currently stores:
- isPartyPausingEnabled
- isAutoHostEnabled
- hostId
- users

The first user to create or join a room becomes host.

Users are stored by socket id.

The server updates playback/media state and broadcasts changes to the room.

## Health endpoint

The health response is based on joined user count:
- fewer than 25 joined users: low
- fewer than 50 joined users: medium
- 50 or more joined users: high

Expected local health response:
- {"load":"low"}

## Sync-A-Rama feature pattern

Sync-A-Rama features follow the existing socket pattern:
1. Client emits a room event.
2. Server validates room/user/host permissions.
3. Server updates in-memory room state.
4. Server broadcasts updated state to the room.
5. Clients render the updated state.

## Current implementation checkpoint

As of the current Sync-A-Rama fork, the app has moved beyond basic SyncLounge rebranding and now includes a working Sync-A-Rama host workflow.

Implemented pieces:

- Sync-A-Rama branding in the app header, browser title, visible room copy, Plex product header, and built-in web player label.
- A Sync-A-Rama panel with nominations, playlist management, and host/controller controls.
- Plex search-based nominations for movies, shows, and episodes.
- Playlist support for movies and episodes, including add, remove, reorder, clear, visibility, and active item state.
- Playlist visibility modes:
  - private
  - next item only
  - public
- Host-only playlist control over the socket room state.
- Server-backed Sync-A-Rama room state in the vendored syncloungeserver package.
- Broadcast of Sync-A-Rama state to room participants through `movieNightState`.
- Active playlist item tracking, including cleanup when the active item is removed or the playlist is cleared.
- Optional playlist auto-play when a media item naturally ends.
- Manual stop remains separate from natural media end, so pressing Stop does not auto-advance the playlist.
- A host controller browser mode opened with `controller=1`.
- Controller windows do not join as additional room participants.
- Controller actions are routed through the real host/player window using BroadcastChannel.
- The controller can manage nominations, manage the playlist, change playlist settings, and trigger playback through the host window.
- Room state smoke coverage exists in `scripts/check-syncarama-socket-state.sh`.

Important compatibility notes:

- The Vuex module namespace `synclounge` remains unchanged for now.
- Config keys such as `synclounge_upnext_trigger_time_from_end` remain unchanged for compatibility.
- Package names such as `syncloungeserver` and `synclounge-libjass` remain unchanged.
- Documentation should reference SyncLounge when describing upstream architecture, compatibility names, package names, or the fork relationship; normal user-facing product docs should present the app as Sync-A-Rama.

## Operator branding configuration

No branding environment variables are required. With no branding variables set,
Sync-A-Rama remains fully branded as Sync-A-Rama: the canonical name is
`Sync-A-Rama`, the current bundled legacy branding asset is used, branding names are visible in
all controlled locations, and the browser title resolves to `Sync-A-Rama` after
runtime config loads.

Common branding settings:

- `BRANDING_NAME`: optional canonical instance name. Empty or whitespace-only
  values fall back to `Sync-A-Rama`. This name also controls the browser tab
  title, even when visible branding text is hidden.
- `BRANDING_IMAGE_URL`: optional custom branding image URL. Empty or
  whitespace-only values use the current bundled legacy branding asset.
- `BRANDING_FAVICON_URL`: optional browser favicon URL. Empty or whitespace-only
  values retain the current bundled favicon.
- `BRANDING_SHOW_NAME`: optional global control for separately rendered branding
  text. Supported Boolean values include `true`, `false`, `1`, `0`, `"true"`,
  `"false"`, `"1"`, and `"0"`. It defaults to `true`.

Advanced location overrides:

- `BRANDING_TOP_BAR_SHOW_NAME`: controls the persistent top application bar.
- `BRANDING_SIGN_IN_SHOW_NAME`: controls the Plex sign-in screen.
- `BRANDING_ROOM_JOIN_SHOW_NAME`: controls the normal room/invite joining screen.
- `BRANDING_ROOM_CREATION_SHOW_NAME`: controls the normal room creation/connect
  screen.
- `BRANDING_ADVANCED_JOIN_SHOW_NAME`: controls the advanced joining flow,
  including client selection, server joining, and the advanced room walkthrough.

Location overrides inherit from `BRANDING_SHOW_NAME`. Empty, whitespace-only, or
unrecognized location override values inherit rather than forcing either `true`
or `false`. If `BRANDING_SHOW_NAME` is empty, unset, or unrecognized, it resolves
to `true`.

Custom branding images may be square icons or wide combined logo/wordmark images.
Sync-A-Rama preserves the image aspect ratio while constraining the image to the
available UI space. Full-page branding locations use a larger responsive image
limit, while the persistent top bar remains compact; there is no operator-facing
image-dimension configuration.

Basic renamed instance:

```yaml
environment:
  BRANDING_NAME: "Example Movie Club"
```

Custom name and image:

```yaml
environment:
  BRANDING_NAME: "Example Movie Club"
  BRANDING_IMAGE_URL: "https://example.com/example-logo.png"
  BRANDING_FAVICON_URL: "https://example.com/example-icon.png"
```

Image-only branding:

```yaml
environment:
  BRANDING_NAME: "Example Movie Club"
  BRANDING_IMAGE_URL: "https://example.com/example-logo.png"
  BRANDING_SHOW_NAME: "false"
```

Image-only by default, but name visible in advanced joining:

```yaml
environment:
  BRANDING_NAME: "Example Movie Club"
  BRANDING_IMAGE_URL: "https://example.com/example-logo.png"
  BRANDING_SHOW_NAME: "false"
  BRANDING_ADVANCED_JOIN_SHOW_NAME: "true"
```

## Future native media serving

Native serving would give Sync-A-Rama a way to play administrator-supplied
media independently of external media servers. Plex remains the current
authentication and playback backend. This direction preserves the planned
Plex abstraction and first-class Jellyfin and Emby support. Existing external
backends retain their originating-source permissions.

- Discover and register media from administrator-configured paths inside
  the container. Use dedicated Docker volumes or bind mounts outside the
  public static directory.
- Inspect metadata and streams, authorize media access, and serve
  browser-compatible video with seeking and HTTP byte-range support.
- Use direct playback for supported formats. Allow remuxing or transcoding
  when needed and supported. Reuse room synchronization and playback controls.

### Common media admission and playback

Native library files and temporary acquisitions use the same admission,
authorization, and playback pipeline. Use a maintained inspector such as
[FFprobe](https://ffmpeg.org/ffprobe.html) to identify container, stream, codec,
and metadata properties. Apply structural and supported-media checks to decide
whether a file can play directly, needs a supported conversion, or must be
rejected. A valid file requiring conversion is a distinct outcome. A successful
probe reports media properties and leaves residual parser and decoder risks.

Keep externally acquired files in quarantine until acquisition has completed
and the common pipeline has admitted the asset. If inspection fails, is
interrupted, or cannot establish that the file meets supported requirements,
reject it and keep it inaccessible to participants. Promptly delete the
rejected temporary file and retry or recover failed cleanup after errors or
restarts. Publish only successfully admitted output.

For administrator-managed library files, failed admission makes the asset
unavailable for playback but must never delete or modify the source file.
Automatic deletion of rejected media applies only to temporary files managed
by Sync-A-Rama.

Use maintained inspection and playback dependencies. Isolate inspection and
optional conversion from the application and acquisition process. Restrict
filesystem permissions and bound file sizes, storage, processing, and serving
resources. Keep approved assets separate from writable staging. If a separate
adapter container needs a shared workspace, give it access to staging only
and give the serving process read access to approved media. Define retention
and cleanup for completed, expired, failed, and orphaned temporary assets.

### Optional external acquisition

A future, source-agnostic adapter would accept an acquisition request and
return a completed file through a defined handoff. The administrator installs
and configures the adapter separately. The adapter acquires the file.
Sync-A-Rama coordinates the request and owns admission, serving, and expiry.
The core application can run without an adapter.

Acquisition is disabled by default. Availability requires explicit
`trusted_mode: true`, a separate enabled acquisition flag, a working and
correctly configured administrator-installed adapter, and verified filesystem,
isolation, authorization, and security prerequisites. Enforce this gate on the
server and fail closed if any prerequisite is missing or invalid. Ordinary
media serving and Plex playback remain available when acquisition is disabled.

`trusted_mode` is for private groups whose administrator knows and trusts
everyone invited. The administrator controls access to the instance and
decides whom to invite. Trusted mode can allow broader participant controls,
but room and action authorization still apply. The feature rules may authorize
legitimate room hosts, including hosts who receive authority through normal
transfers. Trusted mode supplies no independent identity verification or
assurance about files, URLs, dependencies, software, or external services.

Apply established [SSRF protections](https://cheatsheetseries.owasp.org/cheatsheets/Server_Side_Request_Forgery_Prevention_Cheat_Sheet.html)
to URL acquisition. Permit explicit URL schemes, validate resolved
destinations and redirects, block access to internal or protected networks,
and bound downloads, timeouts, and resource use. Enforce these controls at the
network boundary as well as in URL handling. Isolate the acquisition process
from Plex credentials, application secrets, and unrelated host files.

### Beta gate

Temporary playback and acquisition are deferred until the common native
media-serving and admission foundation exists and its security requirements
are verified. Before any beta, verify default-disabled and fail-closed
behavior, room and asset authorization, processing isolation, workspace
permissions and cleanup, URL and egress controls if acquisition is enabled,
browser playback, and ordinary Plex regressions. Use the security requirements
above as acceptance criteria.

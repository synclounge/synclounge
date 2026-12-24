# Sync-A-Rama Current Implementation

This document summarizes the Sync-A-Rama features that are implemented today and the constraints that still apply in regular use.

## Project identity

Sync-A-Rama is currently a SyncLounge fork. It retains the SyncLounge playback-sync foundation, socket room model, Plex authentication flow, and several internal package/module names while adding group movie-night features.

Remaining internal names such as `synclounge`, `syncloungeserver`, and SyncLounge-flavored config keys are technical compatibility details. User-facing documentation and normal product copy should present the project as Sync-A-Rama while still acknowledging the fork relationship and upstream attribution.

## Release and validation workflow

The [beta readiness checklist](beta-readiness.md) tracks outstanding milestone
validation and includes a general regression checklist.

The [release workflow](../.github/workflows/release.yml) is configured to
publish full and web-only images to Docker Hub when semantic-release publishes
a release.

Use a development environment for local development and alpha validation, and
a separately deployed, published Docker image for beta testing. See the
[testing policy](beta-readiness.md#testing-policy) and the
[beta image publication procedure](beta-readiness.md#beta-image-publication).

## Security Remediation 02

Security Remediation 02 merged through
[PR #31](https://github.com/CodeGreer/syncarama/pull/31) at `92a2d954`.
The milestone updated production server dependency resolutions in both npm
lockfiles and upgraded the browser-bundled `fast-xml-parser` from 4.5.3 to
4.5.7. It made no intentional application behavior changes.

- The three Dockerfiles pin their base images by digest and apply targeted
  Alpine package security updates in the final stages.
- The full application and standalone server runtime images use Node.js
  24.24.0 LTS on Alpine 3.25 and omit npm and npx.
- The web-only runtime image uses NGINX 1.30.9 on Alpine 3.24.

### Engineering acceptance

- Six client regression suites and ten server tests passed. Clean dependency
  installations and production builds passed.
- Both production npm audits reported zero vulnerabilities. Trivy reported zero
  findings in the scanned package inventories of the three validated
  `linux/amd64` images.
- Browser mounting, configuration, native add-ons, socket transports,
  reverse-proxy compatibility, and playlist lifecycle checks passed.
- Eight XML compatibility fixtures produced identical behavior on the baseline
  and candidate. The existing external Plex timeline defect reproduced on both.
  Both rebuilt frontend images contained the 4.5.7 parser bundle.
- Independent engineering and disclosure acceptance completed.

The scans cover the inventories they inspected. Browser-bundled dependencies
have separate [security follow-up](roadmap.md#browser-dependency-security).
This acceptance covers local engineering validation. Publication and
[live beta validation](beta-readiness.md#priority-beta-validation) remain
separate steps.

## Implemented features

### Native Library Sorting Parity 02

Top-level Plex TV libraries share the native sorting controls and pager used
for movies. The TV list maps Title, Year, and Unplayed to equivalent native
sorts when advertised and offers the existing Plex expressions as compatibility
options. List and tile layouts keep the active order and loaded pages when
switching layouts. Other Videos sections reported as `movie` use the movie
options advertised for that section.

Targeted alpha validation passed on December 24, 2026. It covered the
development build and startup, TV Shows sort discovery, and Last Episode Date
Added in both directions across multiple pages. Switching directly to Other
Videos reset the TV sort and discovered the destination library's options.
Other Videos Duration sorting passed in both directions across multiple pages.
See the [remaining beta checks](beta-readiness.md#native-library-sorting-validation).

Descriptor availability and support for compatibility expressions can vary
across Plex environments. A failed request can be retried at the same offset,
or the viewer can return to Library default.

The milestone merged through
[PR #30](https://github.com/CodeGreer/syncarama/pull/30) at `24530d22`.

### Native Library Sorting Parity 01

Plex movie libraries offer the same sort controls in list and tile layouts.
Sync-A-Rama discovers available choices from Plex and uses the server's labels,
sort expressions, and preferred directions. Title, Year, Duration, and Progress
remain available through compatibility mappings when equivalent native
descriptors are missing. Plex applies the chosen order across paginated results.
Switching layouts preserves the selected order and loaded items, and narrow
movie lists retain their field labels.

Engineering acceptance and targeted live alpha validation are complete. The
milestone merged through [PR #28](https://github.com/CodeGreer/syncarama/pull/28)
at `6fe4c5bc`. In one verified Plex environment, the sort control exposed all
14 deterministic options advertised there. Alpha verified Date Added in both
directions, loading subsequent pages, preserving content across layout changes,
movie navigation, and adding a movie to the room playlist. The available
options can vary by Plex server, library, and viewer.

See [Plex library browsing](syncarama-architecture-notes.md#plex-library-browsing)
for discovery, pagination, and regression coverage, and
[beta readiness](beta-readiness.md#native-library-sorting-validation) for
the remaining validation.

### Media Backend Abstraction 01

The Plex room-item adapter was implemented, alpha-accepted, and merged through
[PR #26](https://github.com/CodeGreer/syncarama/pull/26) at commit `f7f9aee7`.
It centralizes Plex media identity and metadata projection for nominations and
playlist entries and sends those payloads through provider-independent room
submission actions. The milestone preserves controller authorization, message
contracts, and legacy submission behavior, with regression coverage for those
paths. See the [adapter architecture](syncarama-architecture-notes.md#plex-room-item-adapter)
and [pending beta validation](beta-readiness.md#pending-room-item-adapter-beta-validation).
Plex remains the sole supported backend.

### Host Controller

The host can open a separate Host Controller window for browsing and room management while the main host/player window continues to own playback, socket identity, and sync state.

The Host Controller:

- is a control surface only
- is not a room participant
- does not appear in the attendee list
- is not eligible to become host
- sends commands through the paired main host/player window
- can browse Plex libraries and search results
- can manage nominations, polls, and playlist state

### Nominations

Participants can nominate Plex movies, shows, or episodes. Movies and episodes can be added to the playlist as playable items. Shows/series are useful nomination candidates but are not directly playable playlist items.

### Approval voting

The host can start an approval vote from nominations. Participants can approve or unapprove any candidates while the vote is open. Closing the vote shows winner, tie, or no-approval state.

### Runoff voting

After a vote is closed, the host can start a runoff from the top 2, top 3, or top 5 results. A runoff starts a new voting round and clears previous votes.

### Host playlist

The host can add, remove, reorder, clear, and play playlist items. Playlist state is room-backed and synced to participants.

### Playlist visibility

Playlist visibility supports:

- private
- next item only
- public

Guests see read-only playlist information according to the selected visibility mode.

### Playlist auto-play

Playlist auto-play is optional. When enabled, the host/player window advances to the next playlist item after natural media end. Manual Stop does not auto-advance the playlist.

### Active playlist item tracking

The room tracks the active playlist item. Active state is cleared when the active item is removed or the playlist is cleared.

### Stale Host Controller invalidation after host transfer

When host control transfers away from a user, that user's paired Host Controller becomes inactive. The old controller should show a clear warning, hide or disable stale host controls, and stale controller commands must not change room state.

Server-side host checks remain authoritative; client-side controller invalidation is a clarity and safety layer.

## Current constraints

Sync-A-Rama currently inherits SyncLounge's Plex authentication model:

- Plex authentication is required.
- Every participant needs Plex credentials.
- For supported playback, every participant needs pre-existing Plex access to the originating server/library for each selected item.
- Anonymous guests are not implemented.
- Local-only guest accounts are not implemented.
- Voting-only users are not implemented.
- Votes and room state are not persisted after server restart.
- Plex is currently the only implemented media-server backend.

Jellyfin and Emby are planned as first-class selectable backends. Supporting those backends does not imply a decentralized room model in which every participant routinely uses an independent source. See `docs/roadmap.md` for the intended direction and architectural guidance.

The inherited Plex client contains an unsupported best-effort fallback that searches other Plex servers already available to a participant when the originating item cannot be used.

## Technical notes

- The Vuex room module namespace remains `synclounge`.
- The server package name remains `syncloungeserver`.
- Config keys with `synclounge` names remain for compatibility.
- The server package listens on port `8088` by default. Use the configured port when the environment overrides it.

## Compatibility identifiers intentionally retained

The rebrand intentionally keeps these identifiers until there is a separate compatibility migration plan:

- `synclounge` Vuex namespaces and inherited `synclounge_*` config keys.
- The `syncloungeserver` package and binary name.
- Socket protocol names such as `movieNightState` and `movieNight*` mutating events.
- MovieNight-specific source filenames, Vue component names, helper names, the `movienight` Vuex namespace, and `movienight-controller` BroadcastChannel names.
- The existing bundled `movienight-small-light.png` image and current favicon as temporary legacy assets.

## Local alpha regression checks

See the [local development and alpha smoke checks](../README.md#local-development-and-alpha-smoke-checks)
for the build, socket, and health checks.

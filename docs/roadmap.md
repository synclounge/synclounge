# Sync-A-Rama Roadmap

## Current capabilities

Sync-A-Rama supports synchronized playback, nominations, approval voting,
playlists, and the detached Host Controller.

Plex remains the sole supported media backend and the required sign-in for
participants. Each participant needs existing access to the selected item's
originating server and library. The room and controller workflows should stay
familiar as the app evolves. See [current implementation](current-implementation.md)
for the supported feature set and release packaging.

## Native Library Sorting Parity

Sync-A-Rama should enhance native media browsing, discovery, selection, and
playback while preserving the functionality people use in their media backend.
Aim for complete parity with native Plex library sorting, with incremental
delivery where needed to reach that goal.

- Offer consistent sorting capabilities in list and tile views.
- Expose sorting options appropriate to each library type.
- Apply sorting across the complete library, including results beyond the
  currently loaded page.
- Preserve native sorting semantics and the applicable direction controls.
- Investigate whether and how sorting preferences are retained.
- Prefer backend-native sorting wherever the backend supports it.
- Leave room for Jellyfin and Emby to expose their own sorting capabilities.

Native Library Sorting Parity 01 added native Plex movie library sorting.
Engineering acceptance and targeted live alpha validation are complete. The
milestone merged through [PR #28](https://github.com/CodeGreer/syncarama/pull/28)
at `6fe4c5bc`. See the [current implementation](current-implementation.md#native-library-sorting-parity-01)
and [pending beta checks](beta-readiness.md#native-library-sorting-validation).

[Native Library Sorting Parity 02](current-implementation.md#native-library-sorting-parity-02)
extends the shared controls and pager to top-level television browsing.
Other Videos sections reported as movies use the same movie browsing path.
Targeted alpha validation passed on December 24, 2026.
[Beta acceptance](beta-readiness.md#remaining-beta-acceptance) is pending.

Recommended next sorting milestones, in order:

1. Investigate stable ordering across pages before enabling native random sorting.
2. Persist sort preferences per viewer, backend, server, library, and media context.
3. Expand coverage to additional media types and browsing contexts.

Keep capability discovery specific to each backend and expose the options each
supports, including capabilities unique to Plex, Jellyfin, or Emby.

## Native Library Filtering Parity

Prioritize backend-native filtering and discover which filters the active
backend and library support. Apply filters across the complete library before
pagination so results include matching items beyond the currently loaded page.

- Support duration, year, rating, and date ranges where the backend provides them.
- Expose categorical filters such as genre where supported.
- Combine compatible filters and sorting in the same library view.

Duration ranges are particularly useful for finding movies or episodes that fit
the group's available viewing time.

## Near-term priorities

- Address playback, reconnect, voting, playlist, and controller regressions
  reported through beta testing and regular use.
- Keep the existing Docker publishing workflow compatible. Improve regression
  checks for published images and end-to-end room workflows. Document reusable
  image selection and rollback guidance.
- Complete final visual branding where legacy bundled assets remain, and define
  stable-release checkpoints for playback reliability, packaging, and operator
  documentation.

## Engineering follow-up

### External Plex playback

The external Plex XML wrapper passes parser settings to `parse()` as validation
options. Parser settings belong in the `XMLParser` constructor. Ordinary
attribute-based Plex timeline responses consequently lose attributes and lack
the arrays the timeline consumer expects. The defect was confirmed with
`fast-xml-parser` 4.5.3 and 4.5.7.

Fix the wrapper and add raw XML regression coverage through the real external
Plex fetch, parsing, and timeline processing path. Existing Auto-Host tests mock
the XML fetch, so raw XML compatibility remains unverified by those tests.

### Browser dependency security

Track a future `fast-xml-parser` v5 migration and eventual Vuetify remediation.
The following findings are recorded for the currently bundled versions.

- The parser's stop-node advisory matches the installed version range.
  Sync-A-Rama leaves `stopNodes` disabled.
  [CVE-2026-126066](https://github.com/advisories/GHSA-474x-hrwr-fgx4)
- The validator advisory also matches the installed version range. The app
  invokes validation, and source inspection found that the installed validator
  lacks the specific attribute scanner identified in the advisory.
  [CVE-2026-141469](https://github.com/advisories/GHSA-7cfw-w2rf-f3jc)
- Vuetify preset configuration is static, with no identified room or Plex
  input reaching the affected preset.
  [CVE-2025-8083](https://github.com/advisories/GHSA-3jp5-5f8r-q2wg)
- The app has no identified `VDatePicker` usage.
  [CVE-2025-8082](https://github.com/advisories/GHSA-9w3x-85mw-4fwm)

Reassess dependencies actually bundled into production browser JavaScript on
an ongoing basis, separately from production server npm audits and container
package scans.

### Runtime and tooling

- Update the stale Node.js minimum version declaration after establishing the
  supported minimum.
- Review removal of Yarn Classic tooling that remains in server runtime images.
- Resolve the Vue CLI development dependency's engine-range warning under
  Node 24, existing ESLint warnings, and standalone Stylelint errors.
- Remove the standalone server tests' dependency on the monorepo layout.
- Make smoke-test configuration portable across development environments.

Build and runtime compatibility outside `linux/amd64` remains unverified.
Validate additional target architectures before claiming support.

## Accepted media-server backend direction

Sync-A-Rama is intended eventually to support these selectable media-server backends:

- Plex
- Jellyfin
- Emby

Jellyfin and Emby are accepted as future first-class backends. Plex remains the
only implemented backend, and the roadmap assigns no release dates.

Backend-specific responsibilities should progressively be isolated behind shared interfaces or adapters. These responsibilities include:

- authentication and user identity
- server discovery and connection
- library browsing and search
- media metadata and identifiers
- artwork and image URLs
- playback commands
- player-state polling and reporting
- capability detection
- backend-specific errors

Common room state, synchronization, nominations, voting, playlists, and host-transfer behavior should remain backend-neutral wherever practical.

### Media Backend Abstraction 01

The Plex room-item adapter is implemented, alpha-accepted, and merged through
[PR #26](https://github.com/CodeGreer/syncarama/pull/26) at commit `f7f9aee7`.
[Beta validation](beta-readiness.md#pending-room-item-adapter-beta-validation)
is pending. This milestone covers the Plex nomination and playlist submission
boundary. Broader backend abstraction and Jellyfin and Emby support remain
future work. See the [room-item adapter architecture](syncarama-architecture-notes.md#plex-room-item-adapter).

## External media-server backend progression

A likely development sequence is:

1. Continue stabilizing the current Plex implementation.
2. Identify and document the existing Plex-specific boundaries.
3. Move Plex behavior behind clearer backend interfaces without changing user-visible behavior.
4. Add Jellyfin support through the shared backend model.
5. Add Emby support through the shared backend model.

The exact order of Jellyfin and Emby implementation may change based on technical findings and contributor interest.

## Shared libraries and source access

Sync-A-Rama supports using media servers and libraries already shared with participants through the backend's normal account, permission, and library-sharing system.

Sync-A-Rama does not create, broker, or temporarily grant library access during a group session. Access must be configured through Plex, Jellyfin, Emby, or the applicable backend beforehand.

Each selected item has an originating server and library. The supported playback model assumes that every participant can access that originating source.

Adding Jellyfin or Emby support means allowing shared sources to be provided
through those backends. Mixed-backend rooms and a decentralized model in which
participants routinely use unrelated private sources are outside the immediate
scope.

## Inherited Plex fallback matching

The inherited Plex client currently makes a best-effort attempt to find a matching copy on another Plex server already available to a participant when the originating item cannot be used.

The current matcher searches by title and applies a basic heuristic using title, parent title, grandparent title, and media type. It has no documented confidence threshold or dedicated regression coverage, and its reliability has not been established in group use.

This fallback remains an unsupported safety net. Improvements depend on
demonstrated value in regular group sessions. Cross-backend fallback support
and changes to the existing matcher have no implementation commitment.

## Compatibility and scope

Keep legacy package, configuration, and protocol identifiers until a deliberate
compatibility migration is warranted.

Backends may expose different capabilities. Document backend-specific limits
and keep room behavior consistent wherever practical.

## Native media serving

Native media serving is an accepted future direction. Sync-A-Rama would
discover, register, inspect, and serve files from administrator-configured
storage while reusing room synchronization and playback controls. This
direction carries no release date or implementation authorization.

1. Maintain the existing Plex-backed application and preserve the provider
   abstraction strategy and the Jellyfin and Emby plans.
2. Develop provider-independent media serving when prioritized.
3. Establish and verify one admission and playback pipeline for native library
   files and any future temporary files.
4. Reassess temporary playback once that foundation exists.
5. Consider optional external acquisition only after the preceding architectural
   and security requirements are satisfied.

**Temporary playback and external acquisition are deferred** pending a
sufficiently developed native serving and validation foundation and verified
security controls. Temporary playback and external acquisition remain outside
beta and published-image scope. See the
[native media architecture](syncarama-architecture-notes.md#future-native-media-serving).

## Exploratory directions

- **Spontaneous YouTube playback.** During an existing room session, the host
  pastes a public YouTube URL and participants watch through YouTube's official
  embedded player. Feasibility depends on embed availability, browser autoplay
  restrictions, synchronization and recovery after ad breaks, and differences
  among signed-out, free, and Premium viewers. Keep the existing Plex sign-in
  flow and assess whether playback works without an additional required sign-in.
- **Auto Mode.** Explore curated playback that activates based on who is present,
  with manual host overrides.
- **Channel/Broadcast Mode.** Explore scheduled programming, including playback
  of externally supplied HLS-compatible streams.
- **Interactive features.** Explore additional poll formats, timers, blind
  voting, games, and other room activities. These remain deferred for delivery.

## Deferred work

Library-wide polls, dedicated local accounts, anonymous access, and voting-only
access remain deferred, alongside the interactive features listed above.

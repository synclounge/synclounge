# Sync-A-Rama Beta Readiness and Regression Checklist

Start with the priority beta workflows, then use the detailed checklists
below for broader regression coverage. See [current implementation](current-implementation.md)
for supported features and [engineering acceptance](current-implementation.md#engineering-acceptance)
for the completed local checks.

## Testing policy

- **Alpha** focuses on architecture and implementation review, automated
  regression coverage, security, authorization, build validation, protocol
  compatibility, and targeted critical smoke tests. Use manual alpha testing
  when automated validation cannot adequately address a significant risk.
- **Beta** covers routine manual interface testing, usability, and complete
  real-world movie-night workflows whenever practical. Use a separately
  deployed, published Docker image for beta testing. Reserve development
  environments for development and alpha testing. See the
  [beta tester quick start](beta-tester-quick-start.md).
- **Validation workflow** uses local checks. Work can proceed when automated
  GitHub checks are absent.

## Priority beta validation

Use a published full application image for these checks. Keep them pending
until exercised with real Plex accounts, libraries, and clients.

### Pending room-item adapter beta validation

Media Backend Abstraction 01 was alpha-accepted and merged at `f7f9aee7`.
The following checks are pending on a published beta image that includes the
milestone. Each checkbox records an expected behavior to verify in a beta session.
Record any failures found during validation as defects.

- [ ] Sign in with independently authorized Plex accounts. Create and join a
  room with access to the originating server and library. Verify guest
  nomination and voting permissions and host-only playlist actions.
- [ ] Nominate the same title from search and library browsing and verify clear
  duplicate handling without a second entry.
- [ ] Approve and unapprove candidates in an open poll. Verify departed
  participants' ballots are removed from open totals and that closed results
  remain stable. Run a runoff and promote a playable result to the playlist.
- [ ] Browse and submit nominations and playlist items from the detached Host
  Controller. Transfer host control and verify the previous controller shows
  its inactive warning, hides or disables host controls, and cannot change
  room state. Verify controller windows stay out of the participant list and
  are ineligible to become host.
- [ ] Start live Plex playback and verify synchronization across participants.
- [ ] With auto-play enabled, let a playlist item end naturally and verify the
  next item starts automatically.
- [ ] With auto-play enabled and another item queued, press Stop and verify
  playback stays stopped without advancing the playlist.
- [ ] Verify external Plex playback and timeline handling with live clients.
  Track failures against the [known timeline defect](roadmap.md#external-plex-playback).
  External client compatibility remains unverified.

## Native library sorting validation

### Alpha acceptance

Native Library Sorting Parity 01 completed engineering acceptance and targeted
live alpha validation for Plex movies. See the
[Parity 01 validation summary](current-implementation.md#native-library-sorting-parity-01).

Native Library Sorting Parity 02 passed targeted alpha validation on
December 24, 2026. The checks covered native sort discovery, sort direction and
pagination in TV Shows and Other Videos, and sort reset when switching directly
between those library types. See the
[Parity 02 validation summary](current-implementation.md#native-library-sorting-parity-02).

### Remaining beta acceptance

Beta covers routine interface use and a wider range of Plex server versions,
library configurations, and viewer permissions.

- [ ] In Movies, TV Shows, and Other Videos, verify native ordering in both
  directions where supported. Load additional pages, switch between list and
  tile layouts, and switch library sections to check order, paging, and reset
  behavior.
- [ ] Check that sort selection and direction controls are easy to use at
  mobile and narrow viewport widths, and that movie and TV list labels remain
  visible and understandable.
- [ ] Compare the available sort options and ordering with Plex across library
  configurations and viewer permission levels.
- [ ] Switch television library sections during a pending request and verify
  that the new section loads without extra scrolling or stale results.
- [ ] Exercise additional advertised sorts across supported Plex environments,
  including loading more results and switching between list and tile layouts.
- [ ] Check that a sorted top-level TV library opens the expected show and that
  Other Videos with sparse metadata remain usable in both layouts.
- [ ] From the detached Host Controller, open a sorted show and confirm that
  the room and controller context carry through to season navigation.

## Current constraints

Sync-A-Rama currently inherits SyncLounge's Plex authentication model.

Every participant must sign in with Plex credentials. For supported
playback, each participant must already have Plex access to the originating
server/library for every item the group plans to watch. Sync-A-Rama does not
currently support anonymous guests, local-only guest accounts, or voting-only
users.

The inherited Plex client may attempt to find a matching copy on another Plex
server already available to the participant. This is an unverified,
best-effort safety net and is not part of the supported beta workflow.

Regression checks for participant joining, voting, host transfer, and
multi-household sync use Plex-authenticated participants.


## Public room trust boundary

Sync-A-Rama intentionally keeps the upstream SyncLounge public-room model for beta: a room URL should be treated as joinable by anyone who knows or guesses the room name. Plex login still controls access to Plex accounts, servers, and libraries, but the room socket server does not treat the browser client as trusted just because the user reached a room.

The server now applies Sync-A-Rama-specific safety limits before rebroadcasting shared room state. Nominations and playlist items are whitelisted and trimmed, unknown fields are ignored, malformed items are rejected, nominations and playlist arrays are capped at 100 items each, active polls are capped at 50 options, and votes must reference current poll option IDs. Sync-A-Rama mutating socket actions and chat messages also have generous per-socket fixed-window rate limits to reduce accidental or malicious spam. Chat messages are trimmed, capped, and treated as plain text.

These caps and rate limits protect nomination, poll, vote, playlist, and chat state from unbounded growth in public-room beta use. They are not a replacement for full server-side Plex authorization or token validation, which remains out of scope for the current beta architecture.

The beta server allows cross-origin HTTP and Socket.IO access for self-hosted deployments, alternate LAN hostnames, and reverse-proxy setups. Share actual room names and URLs only with intended participants. Room links provide a way to join and carry no authentication guarantee.

## Host Controller

- [ ] Host can open the Host Controller from the main host/player window.
- [ ] Controller can browse while playback continues in the main window.
- [ ] Controller can nominate titles.
- [ ] Controller can manage nominations.
- [ ] Controller can manage votes.
- [ ] Controller can manage playlist items.
- [ ] Controller shows guidance to keep the main host/player window open.
- [ ] Controller shows an inactive warning if its paired player is no longer host.
- [ ] Inactive controller controls are hidden or disabled.

## Host transfer and old controller behavior

These checks require at least two Plex-authenticated users.

- [ ] User A is host.
- [ ] User A opens the Host Controller.
- [ ] User A confirms controller actions work while User A is host.
- [ ] Host control transfers from User A to User B.
- [ ] User A's Host Controller shows a clear inactive-controller message.
- [ ] User A's Host Controller host controls are hidden or disabled.
- [ ] User A's Host Controller cannot add nominations.
- [ ] User A's Host Controller cannot start, close, clear, or run off votes.
- [ ] User A's Host Controller cannot alter or play playlist items.
- [ ] User B becomes the active host.
- [ ] User B can control playback as host.
- [ ] User B's Host Controller works only if paired with User B's main player window.
- [ ] No stale controller command from User A changes room state after transfer.

## Nominations

- [ ] Participants can nominate from search.
- [ ] Host/controller can nominate from browse/detail pages.
- [ ] Movies and episodes can be added to the playlist.
- [ ] Shows/series can be nominated but are not treated as directly playable playlist items.
- [ ] Duplicate nominations are handled clearly enough for beta.

## Approval voting

- [ ] Host/controller can start a vote from nominations.
- [ ] Guests can approve/unapprove candidates while the vote is open.
- [ ] Host/controller can close the vote.
- [ ] Closed vote shows winner, tie, or no-approval state.
- [ ] Winner/top tied result can be added to the playlist.
- [ ] Runoff Top 2/3/5 works after a closed vote.
- [ ] Runoff starts a new round and clears previous votes.
- [ ] Host/controller can clear the vote.

## Playlist

- [ ] Host/controller can add playable nominations to the playlist.
- [ ] Host/controller can reorder playlist items.
- [ ] Host/controller can remove playlist items.
- [ ] Host/controller can clear the playlist.
- [ ] Active playlist item is shown.
- [ ] Auto-play next item works when enabled.
- [ ] Manual stop does not unexpectedly auto-advance.
- [ ] Playlist visibility modes work well enough for beta.

## Branding and visible copy

- [ ] Browser title says Sync-A-Rama.
- [ ] Join screen says Sync-A-Rama.
- [ ] Built-in player labels say Sync-A-Rama.
- [ ] Startup log says Sync-A-Rama.
- [ ] Runtime config uses the Sync-A-Rama name and the temporary legacy bundled image/favicon until final assets are supplied.
- [ ] No obvious user-facing SyncLounge branding remains in normal flow.

## Local alpha smoke checks

See the [local development and alpha smoke checks](../README.md#local-development-and-alpha-smoke-checks)
when validating changes locally.

## Beta image publication

Security Remediation 02 was accepted using local validation images. Publish a
beta candidate only after completing the following steps for that image.

1. Start from an approved, clean repository revision. Use a build context
   containing only tracked source from that revision, with local runtime
   configuration and credentials excluded.
2. Build the full application image with the root `Dockerfile` for the
   intended target architecture. The validated target is `linux/amd64`.
   Pass the intended release version through the `VERSION` build argument
   and record the exact source commit in the image revision metadata.
   Refresh base image resolution and rebuild the OS package update layers
   with a fresh cache or a build using `--pull --no-cache`. Review approved
   base digests before building, since a pull still honors the pinned digests.
3. Check startup, `/health`, frontend assets and browser mounting, expected
   configuration, socket transport, and production dependencies on the
   actual candidate. Scan that image with current vulnerability data and
   assess its bundled browser dependencies separately.
4. Record the candidate image digest, source revision, architecture, version,
   and validation results. Retain the previously published beta digest for
   rollback.
5. Publish a revision-specific beta tag. Verify the registry image digest and
   platform against the validated candidate, then point the beta alias at that
   same registry digest and verify the alias resolves to it. Use the retained
   digest to restore the alias if a rollback is needed.

The standalone server and web-only images were validated as packaging
variants. This beta procedure publishes only the full application image.
See the [upcoming beta release notes](whats-new-in-syncarama.md#upcoming-beta-release-notes).

## Known beta limitations

- Room state is not persisted after server restart.
- Votes are tied to current socket connection.
- Plex is the only supported backend.
- Library-wide polling is deferred.
- Timers and blind voting are deferred.
- Games are deferred.
- Dedicated user accounts are deferred.
- Anonymous or Plex-free guest access is deferred.

## Auto-Host beta scope

Auto-Host responds to playback started through Sync-A-Rama. Starting different media directly in Plex will not transfer host.

<!-- delivery-loop:goal-prd -->
# Crew Board

> A private, phone-first shared whiteboard where a roller skating crew drops in clips, names them, marks up frames, and talks about them.

**Status:** draft · **Owner:** crew builder · **Updated:** 2026-12-10

## Decide This

| ID  | Question | Default if unanswered | Blocking |
| --- | -------- | --------------------- | -------- |
| Q1  | What is the app called? | "Crew Board" | no |
| Q2  | Supabase pauses free projects after a quiet week. Keep Supabase with a keep-alive ping, or move data and logins to Cloudflare D1? | Keep Supabase. A daily Cloudflare cron pings it. | no |
| Q3  | What is the longest clip the app accepts? | 90 seconds, compressed to 720p | yes: Phase 2 upload limits |
| Q4  | What happens on delete? | Soft delete into a Trash frame for 30 days | no |
| Q5  | How do new friends join? | The owner sends a magic-link invite. No open sign-up. | yes: Phase 0 auth |

## Goal

The crew saves roller skating clips, moves, and routine ideas across camera rolls, group chats, and screen recordings. Nothing is shared, labelled, or easy to find later. The target is one shared board that everyone can arrange, with named and tagged clips, frame-level notes, and comments. It must work well on a phone and cost nothing to run. The value is the combination: no existing tool joins a shared canvas with freeze-frame markup for a small crew.

## Operating Truths

| #   | Claim | Type | Evidence |
| --- | ----- | ---- | -------- |
| T1  | The crew is 6–8 people with 15–20 clips each, so at most about 160 clips. | fact | Owner stated scale in planning call, 2026-12-10 |
| T2  | The running budget is zero dollars. | fact | Owner stated budget in planning call |
| T3  | Most use happens on phones. | assumption | verify by watching device mix in the Phase 3 crew trial |
| T4  | Clips arrive as video files, mostly screen recordings. Social-app import is out. | fact | Owner decision in planning call |
| T5  | Cloudflare R2 free tier gives 10 GB-month storage, 1M writes, 10M reads, and free egress. Usage above the free tier is billed with no hard cap. | fact | [R2 pricing](https://developers.cloudflare.com/r2/pricing/) |
| T6  | 160 clips at 720p and about 15 MB per minute fit inside 10 GB with large headroom. | inference | derived from T1 and T5 |
| T7  | Supabase Free pauses a project after one week of low database activity. Free includes 500 MB database and 2 active projects. | fact | [Supabase pausing](https://supabase.com/docs/guides/platform/free-project-pausing), [pricing](https://supabase.com/pricing) |
| T8  | Durable Objects run on the Cloudflare Workers Free plan. Free-plan operations fail with an error past the daily limit instead of billing. | fact | [DO free tier](https://developers.cloudflare.com/changelog/2025-04-07-durable-objects-free-tier), [DO pricing](https://developers.cloudflare.com/durable-objects/platform/pricing) |
| T9  | A community package binds Excalidraw to Yjs. Excalidraw has no official Yjs binding. | fact | [@mizuka-wu/y-excalidraw starter](https://deepwiki.com/mizuka-wu/excalidraw-yjs-starter) |
| T10 | Excalidraw renders images natively but has no native video element. Clip cards need a custom overlay or thumbnail-plus-player pattern. | assumption | verify by spike in Phase 1 |
| T11 | Native iOS distribution to friends needs Apple's $99 yearly program. | fact | Apple Developer Program terms |
| T12 | ffmpeg.wasm compresses 720p video on mid-range phones in acceptable time. | assumption | verify by spike on two crew phones in Phase 2 |

## Scope

- Invite-only space where every member can edit everything.
- One shared infinite board with labelled frames that act as folders.
- Upload of video files and photos, with an optional credit link to the original skater.
- Titles and tags on every item.
- Full-screen playback with freeze-frame notes and sketches pinned to the timeline.
- Comment threads on clips.
- Phone feed view, filtered by tag or frame.
- Undo, activity trail, and board snapshots with restore.
- Installable web app on phone home screens.

## Non-Goals

- **Native iOS or Android app.** Costs $99 a year to distribute. A Capacitor wrap stays possible later.
- **Instagram, TikTok, or YouTube import.** Official APIs do not allow pulling other people's videos.
- **Roles and permissions.** The crew asked for one equal role.
- **Multiple boards or workspaces.** Version one has one board.
- **Server-side transcoding or adaptive streaming.** Paid services break the zero budget.
- **Public sharing links.** The space stays private.

## Users / Consumers

| Consumer | Use |
| -------- | --- |
| Crew member on phone | Uploads clips, browses the feed, watches full screen, leaves notes and comments |
| Crew member on laptop | Arranges the board, builds frames for routines, sketches on frames |
| Space owner | Invites members, restores snapshots, empties Trash |
| Keep-alive cron | Pings Supabase daily so the free project does not pause |

## Locked Decisions

| ID  | Decision | Consequence |
| --- | -------- | ----------- |
| D1  | Ship as an installable web app. | One codebase for phone and laptop. No App Store. |
| D2  | One board, invite-only, one role. | Any member can move, edit, or delete anything. D9 becomes the safety net. |
| D3  | Accept video and photo files only. A credit link is an optional text field. | No scraping. No embedded third-party players. |
| D4  | Every item has a title and zero or more tags. | Upload asks for a title. Tags power the feed filter. |
| D5  | A frame note stores a timestamp, sketch strokes, and text. Notes appear as markers on the player timeline. | Tapping a marker seeks to the moment and overlays the sketch. |
| D6  | Each clip has one flat comment thread. | No nested replies in version one. |
| D7  | Labelled Excalidraw frames act as folders. An item belongs to the frame that contains it. | Dragging a card into a frame files it. No separate folder tree. |
| D8  | Phones open a feed view by default. The board stays one tap away. | The feed reads item rows, filtered by tag or frame. |
| D9  | Undo, an activity trail, and named snapshots ship at medium priority. | Snapshots store the Yjs document state. Restore replaces the live board. |
| D10 | The stack is Excalidraw, Yjs, a Durable Object relay, Supabase Free, Cloudflare R2, and Cloudflare Pages. | Every service runs on a free tier. Nothing paid enters the build. |
| D11 | Phones compress video with ffmpeg.wasm to 720p before upload. | Upload is slower on device. Storage and playback stay small. |
| D12 | The board layout lives in Yjs. Item facts live in Postgres. Files live in R2. | Each fact has one home. The diagram below sets which store wins on conflict. |
| D13 | Tapping a clip card opens full-screen playback. | The player is a route, not a canvas element. |
| D14 | The bucket is private. Clients get short-lived signed URLs. | No file is reachable without a session. |

```mermaid
flowchart TB
  A["Postgres item row exists?"] -->|no| X["Card is orphaned: hide it, log it"]
  A -->|yes| B["Postgres owns title, tags, notes, comments"]
  B --> C["Yjs owns position and frame membership"]
  C --> D["R2 owns the file bytes"]
  D -->|file missing| E["Show 'upload failed', offer retry"]
```

## Safety Laws

- Refuse new uploads once total R2 storage passes 9 GB.
- Never expose an R2 object through a public URL.
- Never hard-delete an item outside the Trash flow.
- Never accept a sign-up that did not start from an owner invite.
- Never call a paid API or enable a paid plan.

## Acceptance Criteria

| ID  | Observable behavior or artifact | Proves |
| --- | ------------------------------- | ------ |
| A1  | An iPhone and an Android phone add the app to the home screen. It opens full screen with no browser bar. | D1 |
| A2  | Two members on different devices move the same card. Both screens converge within 2 seconds. | D2, D10 |
| A3  | An uninvited email cannot sign in. | D2, Safety Law: invite only |
| A4  | Upload accepts .mp4, .mov, .jpg, .png, .heic, and rejects other types. The credit link field saves and shows on the card. | D3 |
| A5  | Upload cannot finish without a title. Tags added on one device appear on another. | D4 |
| A6  | A member pauses at 0:07, draws a circle, types a note. A second member sees a marker at 0:07, taps it, and sees the circle on that frame. | D5 |
| A7  | A comment posted on one phone appears on another without reload. | D6 |
| A8  | Dragging a card into frame "Choreo" makes the feed's "Choreo" filter show it. | D7, D8, D12 |
| A9  | On a phone the app opens to the feed. Filters by tag and by frame both work. | D8 |
| A10 | A member restores yesterday's snapshot. The board matches it. The activity trail shows who restored it. | D9 |
| A11 | A 60-second 1080p clip uploads as a 720p file under 20 MB. | D11, T12 |
| A12 | Deleting a Postgres item row hides its card on every device. | D12 |
| A13 | Tapping a clip card opens full screen. Back returns to the same board position. | D13 |
| A14 | A copied R2 URL stops working after it expires. A direct bucket URL returns 403. | D14, Safety Law: private bucket |
| A15 | With usage forced past 9 GB, upload shows a "storage full" message and writes nothing. | Safety Law: storage cap |
| A16 | Deleted items sit in Trash and restore with title, tags, notes, and comments intact. | Q4 default, Safety Law: no hard delete |

## Phased Plan

```mermaid
flowchart LR
  P0["0: Skeleton + invites"] --> P1["1: Shared board"]
  P1 --> G1{"Video card spike passes"}
  G1 --> P2["2: Upload + playback"]
  P2 --> P3["3: Titles, notes, comments"]
  P3 --> G2{"Crew trial"}
  G2 --> P4["4: Phone feed"]
  G2 --> P5["5: History + snapshots"]
```

| Phase | Delivers | Exit | Gate |
| ----- | -------- | ---- | ---- |
| 0 | Pages app, PWA manifest, Supabase magic-link invites, keep-alive cron | A1, A3 | none |
| 1 | Excalidraw board, Yjs sync through a Durable Object, frames, presence, clip-card spike | A2, T10 verified | Spike review: card pattern works on a phone |
| 2 | ffmpeg.wasm compression, signed R2 upload, full-screen player, storage cap | A4, A11, A13, A14, A15 | none |
| 3 | Titles, tags, credit link, frame notes with sketches, timeline markers, comments | A5, A6, A7, A12 | Crew trial: 3+ members use it for a week |
| 4 | Phone feed with tag and frame filters | A8, A9 | none |
| 5 | Undo, activity trail, snapshots, Trash | A10, A16 | none |

## Validation Plan

- Unit tests cover the Postgres-versus-Yjs precedence rules and the storage-cap check.
- A two-browser Playwright test covers sync, comments, and frame-note markers.
- Manual checks run on one real iPhone and one real Android phone at every phase exit.
- A staging R2 bucket and a second Supabase project hold test data. Production holds only crew data.
- Before the crew trial, the owner takes a snapshot and confirms a restore round-trip.

## Risks

| Risk | Mitigation |
| ---- | ---------- |
| Excalidraw cannot host a playable video card. | Phase 1 spike. Fallback: thumbnail image element plus a tap-to-play overlay. |
| The community Yjs binding breaks on an Excalidraw upgrade. | Pin both versions. Upgrade only with the A2 test green. |
| Supabase pauses during a quiet week. | Daily cron ping. Q2 can move data to D1 instead. |
| ffmpeg.wasm is too slow or crashes on older phones. | Q3 caps clip length. Fallback: upload original if under 50 MB. |
| A member deletes or rearranges by mistake. | D9 snapshots and Q4 Trash. |
| Free-plan limits change. | Storage cap at 9 GB. Monthly usage check by the owner. |

## Accepted Risk

- **Sketch drawing on a small phone screen is fiddly.** Phones are the main device, but precise sketching suits a laptop. The owner accepted this for version one.
- **Clips of other skaters are stored privately with credit only.** The space is private and non-commercial. The owner accepted this.

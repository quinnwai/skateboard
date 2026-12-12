<!-- delivery-loop:goal-prd -->
# Crew Board

> A private, phone-first shared whiteboard where a roller skating crew drops in clips, names them, marks up frames, and talks about them.

**Status:** draft, Step 1 (artifact route) · **Owner:** crew builder · **Updated:** 2026-12-11

## Route

Step 1 and Step 2 are now built side by side for an A/B test: see `AB-DESIGN.md`. This PRD now targets HANDOFF.md Step 1: a custom page published as a Claude artifact. The artifact's shared database, asset storage, viewer identity and email sharing replace Supabase, R2, the Durable Object relay and magic-link logins. Step 2 (Cloudflare-only) stays the fallback, so the UI talks to storage through one adapter interface.

Rows marked **(changed 2026-12-11)** differ from the 2026-12-10 draft. IDs are unchanged.

## Decide This

| ID  | Question | Default if unanswered | Blocking |
| --- | -------- | --------------------- | -------- |
| Q1  | What is the app called? | "Crew Board" | no |
| Q2  | **(changed 2026-12-11)** One artifact holds 1 GiB of files (T5). If the crew fills it, start a second board artifact, or move to Step 2? | Show a storage meter. Refuse uploads past 950 MB. The owner decides when it gets close. | no |
| Q3  | What is the longest clip the app accepts? | **(changed 2026-12-11)** 60 seconds, re-encoded to 720p at about 1.5 Mbps | yes: Phase 2 upload limits |
| Q4  | What happens on delete? | Soft delete into Trash for 30 days | no |
| Q5  | How do new friends join? | **(changed 2026-12-11)** The owner adds their email in the artifact's Share menu as Editor. No open link. | yes: Phase 0 access |

## Goal

The crew saves roller skating clips, moves, and routine ideas across camera rolls, group chats, and screen recordings. Nothing is shared, labelled, or easy to find later. The target is one shared board that everyone can arrange, with named and tagged clips, frame-level notes, and comments. It must work well on a phone and cost nothing to run. The value is the combination: no existing tool joins a shared canvas with freeze-frame markup for a small crew.

## Operating Truths

Capability limits below were read from the artifact platform on 2026-12-11 (runtime contract 0.2.110): `describe_capabilities` for assets, db, user and comments, and `list_assets` on a fresh artifact.

| #   | Claim | Type | Evidence |
| --- | ----- | ---- | -------- |
| T1  | The crew is 6–8 people with 15–20 clips each, so at most about 160 clips. | fact | Owner stated scale in planning call, 2026-12-10 |
| T2  | The running budget is zero dollars. | fact | Owner stated budget in planning call |
| T3  | Most use happens on phones. | assumption | verify by watching device mix in the crew trial |
| T4  | Clips arrive as video files, mostly screen recordings. Social-app import is out. | fact | Owner decision in planning call |
| T5  | **(changed)** Artifact assets: 32 MiB per file, 1 GiB and 5,000 files per artifact. Accepted video types are mp4 and webm only. Accepted images are png, jpeg, gif and webp. No .mov, no .heic. | fact | `describe_capabilities assets`, `list_assets` usage: max_bytes 1073741824, max_files 5000 |
| T6  | **(changed)** 160 clips fit in 1 GiB only if the average clip stays under about 6 MB, about 30 s at 1.5 Mbps. Storage is the tightest limit. | inference | derived from T1 and T5 |
| T7  | **(changed)** Artifact db: JSON documents, 256 KiB each, 25,000 per artifact, about 100 MB total. Live `onSnapshot` updates over a realtime stream, with about 30 s polling as fallback. Last writer wins. No transactions. | fact | `describe_capabilities db` types; db usage on the trial board: maxDocuments 25000, maxBytes 100000000 |
| T8  | **(changed)** A friend invited by email as Editor holds the `admin` level: they read and write db documents and upload images and video. They can delete only assets they uploaded. People not invited cannot open the artifact. | fact | `describe_capabilities db` access rules, `assets` notes on outside editors |
| T9  | **(changed)** The artifact `comments` capability gives page code `null` for email invitees, so it cannot carry clip comments for the crew. | fact | `describe_capabilities comments` |
| T10 | **(changed)** The page runs inside the claude.ai viewer, in a browser or the Claude app, not as a home-screen PWA. | fact | HANDOFF.md known limits |
| T11 | Native iOS distribution to friends needs Apple's $99 yearly program. | fact | Apple Developer Program terms |
| T12 | **(changed)** The browser's own video encoder (WebCodecs H.264) re-encodes a 60 s clip to 720p on mid-range phones in acceptable time. No wasm download is needed. | assumption | verify on two crew phones in Phase 2 |
| T13 | **(new)** iOS screen recordings save as .mp4. iPhone camera videos save as .mov. | assumption | verify with the crew's own files in Phase 2 |
| T14 | **(new)** Every crew member needs a Claude account to open the board. | fact | HANDOFF.md known limits |

## Scope

- Invite-only space where every member can edit everything.
- One shared board with labelled frames that act as folders.
- Upload of video files and photos, with an optional credit link to the original skater.
- Titles and tags on every item.
- Full-screen playback with freeze-frame notes and sketches pinned to the timeline.
- Comment threads on clips.
- Phone feed view, filtered by tag or frame.
- Undo, activity trail, and board snapshots with restore.
- **(changed)** Opens from one claude.ai link on phone and laptop. The home-screen PWA moves to Step 2.

## Non-Goals

- **Native iOS or Android app.** Costs $99 a year to distribute.
- **Instagram, TikTok, or YouTube import.** Official APIs do not allow pulling other people's videos.
- **Roles and permissions.** The crew asked for one equal role.
- **Multiple boards or workspaces.** Version one has one board.
- **Server-side transcoding or adaptive streaming.** Paid services break the zero budget.
- **Public sharing links.** The space stays private.
- **(new) Home-screen install.** Not possible inside the claude.ai viewer. Step 2 restores it.

## Users / Consumers

| Consumer | Use |
| -------- | --- |
| Crew member on phone | Uploads clips, browses the feed, watches full screen, leaves notes and comments |
| Crew member on laptop | Arranges the board, builds frames for routines, sketches on frames |
| Space owner | Invites members in the Share menu, restores snapshots, empties Trash |

**(changed)** The keep-alive cron is gone: the artifact db does not pause.

## Locked Decisions

| ID  | Decision | Consequence |
| --- | -------- | ----------- |
| D1  | **(changed)** Ship as a Claude artifact page, opened from one claude.ai link. | One codebase for phone and laptop. No App Store, no hosting. No home-screen install until Step 2. |
| D2  | One board, invite-only, one role. **(changed)** Every member is an Editor in the artifact's Share menu. | Any member can move, edit, or delete anything. D9 is the safety net. |
| D3  | Accept video and photo files only. A credit link is an optional text field. **(changed)** Stored types are mp4, webm, jpeg, png, gif, webp. A .mov is re-encoded to mp4 and a .heic is converted to jpeg in the browser where it can; otherwise the upload is refused with a message. | No scraping. No embedded third-party players. iPhone camera clips depend on D11. |
| D4  | Every item has a title and zero or more tags. | Upload asks for a title. Tags power the feed filter. |
| D5  | A frame note stores a timestamp, sketch strokes, and text. Notes appear as markers on the player timeline. | Tapping a marker seeks to the moment and overlays the sketch. |
| D6  | Each clip has one flat comment thread. **(changed)** Comments are db documents, one per comment, not the platform's comment pins (T9). | No nested replies in version one. Comments show inside the player. |
| D7  | **(changed)** Labelled frames on a custom pan-and-zoom board act as folders. An item belongs to the frame that contains its centre. Excalidraw and Yjs are dropped. | Dragging a card into a frame files it. No separate folder tree. Smaller bundle, video cards are plain DOM. |
| D8  | Phones open a feed view by default. The board stays one tap away. | The feed reads item documents, filtered by tag or frame. |
| D9  | Undo, an activity trail, and named snapshots ship at medium priority. **(changed)** A snapshot is one db document holding every item's position, frame, title and tags, plus every frame. Restore writes those values back. Undo covers your own last moves in this visit. | Snapshots stay under 256 KiB for about 1,000 items. |
| D10 | **(changed)** The stack is one static page (TypeScript, built by Vite) published as an artifact, using the artifact `db`, `assets` and `user` capabilities. All storage goes through one `Store` adapter. | Nothing to host or pay for. Step 2 swaps the adapter for Durable Object + R2. |
| D11 | **(changed)** Phones re-encode video with the browser's WebCodecs H.264 encoder to 720p, about 1.5 Mbps, through the mediabunny library. Sound is re-encoded to AAC where the browser can, else dropped with a notice. Where WebCodecs is missing, an mp4 or webm under 32 MiB uploads as is. | No wasm download. Some browsers drop sound. |
| D12 | **(changed)** One store for facts and layout: an `items/{id}` document holds title, tags, credit, position and asset id. Frames, notes, comments, activity and snapshots are their own documents. File bytes live in artifact assets. | The diagram below sets what wins on conflict. |
| D13 | Tapping a clip card opens full-screen playback. | The player is a view, not a canvas element. Back returns to the same board position. |
| D14 | **(changed)** Files are served only through the artifact's own `/_blob/` path, to people who can open the artifact. No signed URLs. | No file is reachable without an invite to the artifact. |

```mermaid
flowchart TB
  A["items/{id} document exists and is not in Trash?"] -->|no| X["Card is hidden"]
  A -->|yes| B["The item document owns title, tags, credit, position"]
  B --> C["Frame membership is computed from position"]
  C --> D["Artifact assets own the file bytes"]
  D -->|file missing| E["Show 'upload failed', offer retry"]
```

## Safety Laws

- **(changed)** Refuse new uploads once artifact asset storage passes 950 MB (of 1 GiB).
- **(changed)** Never share the artifact publicly or by open link.
- Never hard-delete an item outside the Trash flow. Asset bytes are deleted only when Trash is emptied.
- Never call a paid API or enable a paid plan.

## Acceptance Criteria

| ID  | Observable behavior or artifact | Proves |
| --- | ------------------------------- | ------ |
| A1  | **(changed)** On an iPhone and an Android phone the claude.ai link opens the board with a phone layout and no sideways scroll. | D1 |
| A2  | Two members on different devices move the same card. Both screens converge within 2 seconds while the realtime stream is up. | D2, D10 |
| A3  | **(changed)** A Claude account that was not invited cannot open the board. | D2, Safety Law: no public share |
| A4  | **(changed)** Upload stores .mp4, .webm, .jpg, .png, .gif, .webp. A .mov becomes an mp4 and a .heic a jpeg where the browser can convert it, else upload shows a clear refusal. Other types are refused. The credit link saves and shows on the card. | D3 |
| A5  | Upload cannot finish without a title. Tags added on one device appear on another. | D4 |
| A6  | A member pauses at 0:07, draws a circle, types a note. A second member sees a marker at 0:07, taps it, and sees the circle on that frame. | D5 |
| A7  | A comment posted on one phone appears on another without reload. | D6 |
| A8  | Dragging a card into frame "Choreo" makes the feed's "Choreo" filter show it. | D7, D8, D12 |
| A9  | On a phone the app opens to the feed. Filters by tag and by frame both work. | D8 |
| A10 | A member restores yesterday's snapshot. The board matches it. The activity trail shows who restored it. | D9 |
| A11 | **(changed)** A 60-second 1080p clip uploads as a 720p mp4 under 12 MB. | D11, T12 |
| A12 | **(changed)** Deleting an item document hides its card on every device. | D12 |
| A13 | Tapping a clip card opens full screen. Back returns to the same board position. | D13 |
| A14 | **(changed)** A copied `/_blob/` URL opened by an account without access returns no file. | D14 |
| A15 | **(changed)** With usage forced past 950 MB, upload shows a "storage full" message and writes nothing. | Safety Law: storage cap |
| A16 | Deleted items sit in Trash and restore with title, tags, notes, and comments intact. | Q4 default, Safety Law: no hard delete |

## Phased Plan

```mermaid
flowchart LR
  P0["0: Page skeleton + Store adapter"] --> P1["1: Shared board"]
  P1 --> P2["2: Upload + playback"]
  P2 --> P3["3: Titles, notes, comments"]
  P3 --> G2{"Crew trial"}
  G2 --> P4["4: Phone feed"]
  G2 --> P5["5: History + snapshots"]
```

**(changed)** All phases ship in the first Step 1 build, because the platform removes the infrastructure work. The crew trial gate still decides what to polish.

| Phase | Delivers | Exit | Gate |
| ----- | -------- | ---- | ---- |
| 0 | Artifact page, capability declaration, `Store` adapter with an in-memory twin for tests, Share-menu invites | A1, A3 | none |
| 1 | Pan-and-zoom board, frames, live sync through db | A2 | none |
| 2 | WebCodecs re-encode, asset upload, full-screen player, storage cap | A4, A11, A13, A14, A15 | none |
| 3 | Titles, tags, credit link, frame notes with sketches, timeline markers, comments | A5, A6, A7, A12 | Crew trial: 3+ members use it for a week |
| 4 | Phone feed with tag and frame filters | A8, A9 | none |
| 5 | Undo, activity trail, snapshots, Trash | A10, A16 | none |

## Validation Plan

- Unit tests cover the precedence rules, frame membership, and the storage-cap check.
- **(changed)** A two-page Playwright test runs against the in-memory `Store` twin and covers sync, comments, and frame-note markers.
- Manual checks run on one real iPhone and one real Android phone at every phase exit.
- **(changed)** A separate private test artifact holds test data. The crew artifact holds only crew data.
- Before the crew trial, the owner takes a snapshot and confirms a restore round-trip.

## Risks

| Risk | Mitigation |
| ---- | ---------- |
| **(changed)** 1 GiB fills before 160 clips. | 60 s cap, 1.5 Mbps re-encode, storage meter, Q2. |
| **(changed)** WebCodecs is missing or slow on an older phone. | Upload the original mp4 or webm if under 32 MiB. Ask for shorter clips. |
| **(changed)** iPhone camera .mov clips cannot convert on some browsers. | Message asks the member to share as a screen recording or trim it. T13 check. |
| **(changed)** Realtime stream drops and sync falls back to 30 s polling. | Acceptable for 6–8 people. A2 is measured with the stream up. |
| **(new)** A friend won't make a Claude account. | Confirm with the crew before the trial. Step 2 is the fallback. |
| A member deletes or rearranges by mistake. | D9 snapshots and Q4 Trash. |
| **(changed)** Platform limits change. | Storage meter reads live usage. Re-check capabilities before each release. |

## Accepted Risk

- **Sketch drawing on a small phone screen is fiddly.** The owner accepted this for version one.
- **Clips of other skaters are stored privately with credit only.** The space is private and non-commercial. The owner accepted this.
- **(new) Some browsers drop sound when re-encoding.** The upload says so when it happens. Revisit after the trial.

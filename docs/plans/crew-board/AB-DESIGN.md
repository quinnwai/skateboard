# Crew Board: A/B prototypes

**Status:** draft · **Updated:** 2026-12-12 · Builds on `PRD.md` (Step 1) and `HANDOFF.md` (Step 2)

## Why two prototypes

The owner's two worries about the artifact route:

1. **File limits.** The artifact stores mp4, webm and four image types, 32 MiB per file, 1 GiB in total. A self-hosted R2 bucket takes any file type and 10 GB for free.
2. **Ease of use.** A custom board written for the artifact, against Excalidraw, a mature open-source whiteboard.

So we build both and let the crew use each one for real.

| | Prototype A: artifact | Prototype B: self-hosted |
| --- | --- | --- |
| Opens from | one claude.ai link | your own URL, home-screen install |
| Sign-in | Claude account, Share menu invite | email PIN through Cloudflare Access (no Claude account) |
| Board | custom phone-first board (`apps/artifact`) | Excalidraw 0.18 (`apps/selfhost`) |
| Sync | artifact `db` | one Durable Object over a WebSocket |
| Files | artifact assets: 32 MiB each, 1 GiB total, mp4/webm/png/jpeg/gif/webp | R2: 95 MB per upload (Worker body limit), 9 GB cap, also stores .mov |
| Cost | $0 | $0 inside free tiers |

Both prototypes convert every video on the phone to a 720p mp4 before upload, so the file-limit difference mostly shows up with long clips, very large photos and phones that can't convert.

Everything that is not the board or the backend is shared in `packages/core`: the player with timestamp notes and sketches, comments, upload with in-browser re-encode, tags, the feed, activity, snapshots and Trash. Both apps talk to storage through one `Store` interface, so the comparison isolates the board and the hosting, not two different feature sets.

## Phone-first interaction model

The trial board showed two problems: four fixed quadrants felt rigid, and touching a section dragged it. Phone whiteboards that work well (Freeform, FigJam mobile, Miro mobile) share a few rules. Prototype A follows them. Prototype B keeps Excalidraw's own behaviour, with only the additions listed below, so the test measures Excalidraw as it is.

### Rules for Prototype A

| Rule | What it means here |
| --- | --- |
| One finger on empty space pans. | Also on a group's background. Groups never move from a stray touch. |
| Two fingers pinch to zoom and pan. | Zoom stays centred under the fingers. |
| Tap opens, it never moves. | Tap a clip: full-screen player. Tap a group's label: its menu (rename, colour, add clip here, move). |
| Long-press to pick up. | Press a clip for about 0.4 s: it lifts, then drags. Moving more than 8 px before that pans the board instead. |
| Moving a group is a deliberate mode. | "Move" in the group's menu, then drag its label. The clips inside move with it. |
| Actions sit in the thumb zone. | A bottom bar: Feed / Board switch, a large + button, filter. Sheets slide up from the bottom, never centred pop-ups. |
| Touch targets are at least 44 pt. | Card titles, tag chips, markers on the timeline. |
| Safe areas are respected. | Nothing under the notch or the home bar. |
| Desktop still feels normal. | Mouse drag moves a card at once, wheel pans, Ctrl or pinch on a trackpad zooms. |

### Less structure: groups, not quadrants

- The board starts empty, with a hint: "Tap + to add a clip".
- A **group** is a soft tinted area with a label. Anyone can draw one, at any size, anywhere. A new board offers four starter groups (Moves, Choreo ideas, Inspiration, Practice) as suggestions, not a fixed grid.
- A clip belongs to the group that holds its centre, as D7 says. A clip outside every group is fine.
- **Tags do most of the sorting.** The feed filters by tag and by group, so the board layout can stay loose.
- Adding to a group: open its label menu, then "Add clip here", or use + while the group fills the screen.

### What Prototype B adds to Excalidraw

- A clip is an Excalidraw image (its first frame) whose link opens the player. Selecting a clip also shows a Play button in the bottom bar.
- Excalidraw frames are the groups. Membership comes from the element's frame.
- The same bottom bar, feed, player, comments and upload sheet as A.
- Excalidraw keeps its own touch behaviour (selection tool by default: one finger draws a selection box, two fingers pan). Changing it would hide what the test is meant to measure.
- Images can't be dropped or pasted straight into Excalidraw: they must go through + Add, so they are converted and stored in R2.

## A/B test protocol

A crew of 6–8 people is too small for statistical significance. The test gives clear qualitative answers and a few comparable numbers.

**Design.** Within-subject. Everyone uses both prototypes. Half start with A, half with B, then they swap after a week.

**Session 1 (20 minutes, each prototype, on the member's own phone).** The owner watches and does not help. Tasks:

1. Upload a clip from the camera roll, title it, tag it.
2. Find the clip tagged `[spin]` that someone else posted.
3. Pause a clip at a given moment, circle something, write a note.
4. Move a clip into the "Choreo ideas" group.
5. Comment on another member's clip.
6. Create a new group and put two clips in it.

Record for each task: done or not, time, and count of slips (an accidental move, pan or zoom, a wrong tap).

**Week of use.** Each prototype shows a small "Feedback" link. Count uploads, notes and comments per member from the activity trail. Note every refused or failed upload with its file type and size.

**End of each week.** The System Usability Scale (10 questions, 1–5) and three open questions: what was annoying, what was missing, which one you would keep.

**Decision rule.**

| Result | Choice |
| --- | --- |
| B clearly preferred, or A's file limits blocked real clips | Go with B |
| A preferred or tied, no blocked uploads, everyone has a Claude account | Go with A (no hosting to maintain) |
| Split | Keep the preferred board, move it onto the other backend through the `Store` adapter |

## Status of this draft

| | Prototype A | Prototype B |
| --- | --- | --- |
| Built | yes | yes |
| Two-phone browser test (upload, live sync, group filter, note with sketch, comment) | passes against the in-browser store | passes against `wrangler dev` |
| Live | private artifact, ready to share | needs your Cloudflare account: steps in `apps/selfhost/README.md` |
| Not yet checked | the real artifact runtime with two accounts; real iPhone and Android | real phones; Access sign-in |

Video sound: headless Chromium has no AAC encoder, so test uploads lost their sound. Phone browsers usually have one. The upload names it when sound is dropped. Check on crew phones.

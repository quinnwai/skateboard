# Crew Board: handoff to a Claude Code cloud session

## Why a handoff
This plan was drafted on a work (PressW) account. The crew board is a personal project, so build it from a Claude Code cloud session on your personal paid account, attached to `github.com/quinnwai/skateboard`.

## Setup
1. Add `PRD.md` and this file to the repo at `docs/plans/crew-board/`, and push.
2. Start a Claude Code cloud session on your personal account with the `quinnwai/skateboard` repo.
3. Paste the prompt at the bottom.

## The route
| Step | What | Lives where |
| --- | --- | --- |
| 0 | Whiteboard trial, with no code, to check whether a shared canvas is enough | Claude Whiteboard artifact on your personal account |
| 1 | Custom artifact page: board, clip player with timestamp notes and sketches, tags, phone feed, comments | Source in the repo, published as a Claude artifact |
| 2 | Fallback if Claude accounts don't work for the crew: Cloudflare-only build | Same repo, deployed to Cloudflare Pages + Durable Object + R2 + Access email PIN |

Step 1 replaces most of the PRD's stack. The artifact's shared data, uploads, viewer identity and comments do the jobs of Supabase, R2, the sync relay and logins. Keep the code portable, so Step 2 can reuse the UI.

## Known limits to design around
| Limit | Plan |
| --- | --- |
| Every friend needs a Claude account, invited by email | Confirm with the crew before Step 1 |
| Artifact uploads cap at about 32 MiB per file | Compress on the phone, or ask for clips under about 60 s |
| The Whiteboard has no timestamp notes, tags or restore | That's the reason for Step 1 |
| An artifact runs inside the claude.ai viewer, not as a home-screen PWA | Accept for v1. Step 2 restores the PWA |

## What to judge after the Step 0 week
- Did people upload and arrange clips from their phones?
- Did anyone miss timestamp notes, tags or history enough to justify Step 1?
- Did any upload fail because of size?

## Prompt to paste
> Read `docs/plans/crew-board/PRD.md` and `docs/plans/crew-board/HANDOFF.md`. This is a private shared board for my roller skating crew: 6–8 friends, about 15–20 clips each, mostly phone screen recordings, with a $0 running budget.
>
> First, make me a Claude Whiteboard artifact to trial with the crew. Give it sections for "Moves", "Choreo ideas", "Inspiration (other skaters)" and "Practice clips". Add a sticky that explains the conventions: a title on every clip, a tag word in square brackets, and frame stills captioned with their timestamp for notes. Then tell me how to invite friends as editors.
>
> Next, update the PRD for the custom artifact route described in HANDOFF.md, Step 1. Replace the Supabase, sync relay and R2 decisions with artifact capabilities, check the current capability limits before relying on them, and keep the existing decision and criterion IDs. Show me the changed decisions before writing code.
>
> Once I approve, build Step 1 in this repo on a new branch, publish it as an artifact on my account, and open a PR. Commit as you go.

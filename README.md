# Skateboard

Crew Board: a private shared board for a roller skating crew. Post clips, title and tag them, arrange them in loose groups, pause on a moment to sketch and write a note, and comment.

Two prototypes for an A/B test, sharing one core:

| | Where | Board |
| --- | --- | --- |
| [Prototype A](apps/artifact/README.md) | Claude artifact | custom, phone-first |
| [Prototype B](apps/selfhost/README.md) | Cloudflare Worker + Durable Object + R2 | Excalidraw |

- Plans: [`docs/plans/crew-board/`](docs/plans/crew-board/) (PRD, handoff, A/B design and test protocol).
- Shared code: [`packages/core`](packages/core/src) (Store interface, logic, video conversion, feed, player, upload, history).

## Develop

```bash
npm install
```

```bash
npm test
```

```bash
npm run typecheck
```

Two-phone browser test, against a running prototype (see each README):

```bash
node tests/e2e/two-devices.mjs http://localhost:4173/ path/to/clip.mov
```

```bash
node tests/e2e/two-devices.mjs http://localhost:8787/ path/to/clip.mov "" b
```

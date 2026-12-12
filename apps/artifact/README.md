# Prototype A: Crew Board as a Claude artifact

A custom phone-first board published as a Claude artifact. The artifact's own `db`, `assets` and `user` capabilities hold the data, the files and who is who. No hosting.

Published artifact: https://claude.ai/artifact/9JHwNsk54T1yX9xXANhW9i (slug `43333106-03e3-4775-8733-a33cfee0fb3d`, private to the owner until shared).

## Run it locally

```bash
npm install && npm run build -w apps/artifact && npx vite preview --port 4173 -c apps/artifact/vite.config.ts apps/artifact
```

Outside the Claude viewer the page falls back to an in-browser store, so two tabs act as two phones.

## Publish a new version

Build, then publish every file in `apps/artifact/dist` to the slug above with the artifacts tool (`publish_files`, mode `replace`, so old hashed bundles are removed). The capability declaration (`db`, `assets`, `user` with the `profile` scope) carries over between versions.

## Invite the crew

On the artifact page: **Share**, add each friend's email, set them to **Editor**. Editors can upload; Viewers and Commenters can only watch. Each friend needs a Claude account on that email.

## Limits (checked 2026-12-11)

32 MiB per file, 1 GiB and 5,000 files per artifact, mp4 or webm video, png, jpeg, gif or webp images. The upload sheet converts .mov and HEIC on the phone first. The board refuses uploads past 950 MB.

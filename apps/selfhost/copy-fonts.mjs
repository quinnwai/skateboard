// Copy Excalidraw's fonts into public/ so the site serves them itself (no CDN).
import { cpSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createRequire } from 'node:module';

const entry = createRequire(import.meta.url).resolve('@excalidraw/excalidraw');
let dir = dirname(entry);
while (!existsSync(join(dir, 'dist', 'prod', 'fonts'))) dir = dirname(dir);
cpSync(join(dir, 'dist', 'prod', 'fonts'), 'public/fonts', { recursive: true });

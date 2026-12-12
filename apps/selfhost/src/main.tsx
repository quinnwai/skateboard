import { createRoot } from 'react-dom/client';
import { CrewApp } from '@crew/core';
import { ExcalidrawBoard } from './ExcalidrawBoard';
import { SelfhostStore } from './selfhostStore';
import './board.css';

// Serve Excalidraw's fonts from this site, not a CDN.
(window as unknown as { EXCALIDRAW_ASSET_PATH: string }).EXCALIDRAW_ASSET_PATH = '/';

createRoot(document.getElementById('root')!).render(
  <CrewApp store={new SelfhostStore()} Board={ExcalidrawBoard} variant="Prototype B · self-hosted (Excalidraw)" />,
);

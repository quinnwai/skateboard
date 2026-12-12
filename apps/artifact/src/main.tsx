import { createRoot } from 'react-dom/client';
import { CrewApp, MemoryStore, type Store } from '@crew/core';
import { Board } from './Board';
import { ArtifactStore, claudeRuntime } from './artifactStore';

const root = createRoot(document.getElementById('root')!);

async function start() {
  const claude = claudeRuntime();
  const forceMemory = new URLSearchParams(location.search).has('memory');
  let store: Store;
  if (claude && !forceMemory) {
    try {
      store = await ArtifactStore.connect(claude);
    } catch (e) {
      root.render(<p className="empty">{(e as Error).message}</p>);
      return;
    }
  } else {
    // Local development and tests: two tabs act as two devices.
    store = new MemoryStore('crew-artifact-dev');
  }
  root.render(<CrewApp store={store} Board={Board} variant="Prototype A · artifact" />);
}

void start();

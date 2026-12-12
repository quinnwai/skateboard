import type { Store } from '../store';
import type { Activity, Docs, Group, Item, Person } from '../types';

export type Layout = {
  /** Groups as the board sees them (A: group docs, B: Excalidraw frames). */
  groups: Array<{ id: string; name: string }>;
  /** Which group each live item sits in. */
  membership: Map<string, string | null>;
};

export type BoardProps = {
  store: Store;
  me: Person;
  items: Docs<Item>;
  groups: Docs<Group>;
  visible: boolean;
  onOpen: (itemId: string) => void;
  onLayout: (layout: Layout) => void;
  /** Ask the app to open the upload sheet aimed at a group. */
  onAddToGroup: (groupId: string) => void;
  log: (verb: Activity['verb'], label: string, target?: string) => void;
};

/** What the app asks of whichever board is mounted. */
export type BoardHandle = {
  /** Where a new card of width w goes, optionally inside a group. */
  placeNew: (w: number, groupId?: string) => { x: number; y: number };
  /** Scroll the board so this item is in view. */
  reveal: (itemId: string) => void;
  /** Board-specific state for snapshots (B: the Excalidraw scene). */
  exportState?: () => unknown;
  importState?: (state: unknown) => Promise<void>;
};

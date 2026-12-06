import * as Haptics from 'expo-haptics';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useSharedValue, type SharedValue } from 'react-native-reanimated';

import { newUuid } from '@/lib/events/ids';
import { place, placedSessionIds, replace, unplace } from '@/lib/term/doc';
import type { TermPlanDoc } from '@/lib/term/types';

/** Where a lifted item can land. Anywhere off the grid counts as the tray. */
export type DropTarget = { kind: 'block'; placementId: string } | { kind: 'grid' } | { kind: 'tray' };

/** What is being dragged: a session from the tray, or a block from the grid. */
export type Dragged = { from: 'tray'; sessionId: string } | { from: 'grid'; placementId: string };

export type Rect = { x: number; y: number; width: number; height: number };

/** The drop zones in window coordinates; the viewport is the planner's scrolling area. */
export type Zones = { viewport?: Rect; grid?: Rect; tray?: Rect; blocks: Map<string, Rect> };

/**
 * The doc after a drop (spec section 4), or the same doc when the drop changes nothing. Sessions keep
 * their own day and time wherever they land.
 */
export function dropResult(doc: TermPlanDoc, dragged: Dragged, target: DropTarget, newId: string): TermPlanDoc {
  if (target.kind === 'grid') {
    // A block dropped on an empty part of the grid snaps back.
    return dragged.from === 'tray' ? place(doc, dragged.sessionId, newId) : doc;
  }
  if (target.kind === 'tray') {
    if (dragged.from === 'tray' || !doc.placements.some(p => p.id === dragged.placementId)) return doc;
    return unplace(doc, dragged.placementId);
  }

  const onto = doc.placements.find(p => p.id === target.placementId);
  if (!onto) return doc;
  if (dragged.from === 'tray') {
    // `replace` would drop the target without placing anything when the session is already placed.
    if (placedSessionIds(doc).has(dragged.sessionId)) return doc;
    return replace(doc, onto.id, dragged.sessionId, newId);
  }
  const lifted = doc.placements.find(p => p.id === dragged.placementId);
  if (!lifted || lifted.id === onto.id || lifted.sessionId === onto.sessionId) return doc;
  return replace(unplace(doc, lifted.id), onto.id, lifted.sessionId, newId);
}

const contains = (r: Rect, x: number, y: number) => x >= r.x && x <= r.x + r.width && y >= r.y && y <= r.y + r.height;

/**
 * The drop target under a point, or null when the zones weren't measured. The tray wins over blocks
 * scrolled under it; a block or the grid counts only where the planner's scrolling area shows it.
 */
export function dropTargetAt(zones: Zones, x: number, y: number): DropTarget | null {
  const { viewport, grid, tray } = zones;
  if (!viewport || !grid || !tray) return null;
  if (contains(tray, x, y)) return { kind: 'tray' };
  if (!contains(viewport, x, y) || !contains(grid, x, y)) return { kind: 'tray' };
  for (const [placementId, r] of zones.blocks) if (contains(r, x, y)) return { kind: 'block', placementId };
  return { kind: 'grid' };
}

/** A view whose place on screen can be measured. */
export type Measurable = { measureInWindow: (callback: (x: number, y: number, width: number, height: number) => void) => void };

/** 'root', 'viewport', 'grid', 'tray', 'block:<placementId>' (also a drop zone), or 'source:<sessionId>' for a tray item. */
export type ZoneKey = 'root' | 'viewport' | 'grid' | 'tray' | `block:${string}` | `source:${string}`;

export type Lifted = { dragged: Dragged; label: string; size: { width: number; height: number } | null };

export type DragDrop = {
  /** The item being dragged, null when nothing is. */
  lifted: Lifted | null;
  /** False while a save runs: nothing can be lifted then. */
  enabled: boolean;
  /** The finger, in window coordinates; written on the UI thread while dragging. */
  x: SharedValue<number>;
  y: SharedValue<number>;
  /** Where the ghost's corner sits from the finger, in the root view's coordinates. */
  dx: SharedValue<number>;
  dy: SharedValue<number>;
  /** True from the long press until release, so the pan can take over the touch. */
  active: SharedValue<boolean>;
  /** A stable callback ref that registers a view under a key. */
  ref: (key: ZoneKey) => (view: Measurable | null) => void;
  /** Starts a drag of the item registered as `source`, held at window point x, y. The gesture keeps `x`, `y` and `active` up to date. */
  lift: (dragged: Dragged, label: string, source: ZoneKey, x: number, y: number) => void;
  /** Ends the drag at a window point: measures the zones (re-measured at each lift), then drops. */
  release: (x: number, y: number) => Promise<void>;
  cancel: () => void;
  /** Ends the drag on a target; null changes nothing. */
  onDrop: (target: DropTarget | null) => void;
};

const measure = (view: Measurable | undefined): Promise<Rect | undefined> =>
  new Promise(resolve => {
    if (!view) return resolve(undefined);
    view.measureInWindow((x, y, width, height) => resolve({ x, y, width, height }));
  });

type Drag = { dragged: Dragged; zones: Promise<Zones> };

/**
 * Drag and drop on the planner: views register as zones with `ref`, a long press calls `lift` (which
 * measures them, since the planner may have scrolled), and release drops on what is under the finger.
 * `onChange` gets the new doc only when a drop changes something; nothing lifts while `busy`.
 */
export function useDragDrop(doc: TermPlanDoc, onChange: (next: TermPlanDoc) => void, busy = false): DragDrop {
  const [lifted, setLifted] = useState<Lifted | null>(null);
  const x = useSharedValue(0);
  const y = useSharedValue(0);
  const dx = useSharedValue(0);
  const dy = useSharedValue(0);
  const active = useSharedValue(false);
  const views = useRef(new Map<ZoneKey, Measurable>());
  const refs = useRef(new Map<ZoneKey, (view: Measurable | null) => void>());
  const drag = useRef<Drag | null>(null);
  const latest = useRef({ doc, onChange, busy });
  useEffect(() => {
    latest.current = { doc, onChange, busy };
  });

  const ref = useCallback((key: ZoneKey) => {
    let callback = refs.current.get(key);
    if (!callback) {
      callback = view => {
        if (view) views.current.set(key, view);
        else views.current.delete(key);
      };
      refs.current.set(key, callback);
    }
    return callback;
  }, []);

  const end = useCallback(() => {
    drag.current = null;
    active.value = false;
    setLifted(null);
  }, [active]);

  const onDrop = useCallback(
    (target: DropTarget | null) => {
      const current = drag.current;
      end();
      if (!current || !target) return;
      const { doc: now, onChange: change } = latest.current;
      const next = dropResult(now, current.dragged, target, newUuid());
      if (next !== now) change(next);
    },
    [end],
  );

  const lift = useCallback(
    (dragged: Dragged, label: string, source: ZoneKey, fingerX: number, fingerY: number) => {
      if (latest.current.busy) return;
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined);
      setLifted({ dragged, label, size: null });
      const found = views.current;
      const blockKeys = [...found.keys()].filter(k => k.startsWith('block:'));
      const measured = Promise.all(
        (['root', source, 'viewport', 'grid', 'tray', ...blockKeys] as ZoneKey[]).map(k => measure(found.get(k))),
      );
      const current: Drag = {
        dragged,
        zones: measured.then(([, , viewport, grid, tray, ...blocks]) => {
          const measuredBlocks = new Map<string, Rect>();
          blockKeys.forEach((k, i) => {
            const r = blocks[i];
            if (r) measuredBlocks.set(k.slice('block:'.length), r);
          });
          return { viewport, grid, tray, blocks: measuredBlocks };
        }),
      };
      drag.current = current;
      // The ghost appears once the lifted item is measured, with the finger where it held the item.
      void measured.then(([root, from]) => {
        if (!root || !from || drag.current !== current) return;
        dx.value = from.x - fingerX - root.x;
        dy.value = from.y - fingerY - root.y;
        setLifted({ dragged, label, size: { width: from.width, height: from.height } });
      });
    },
    [dx, dy],
  );

  const release = useCallback(
    async (atX: number, atY: number) => {
      const current = drag.current;
      if (!current) return;
      const zones = await current.zones;
      if (drag.current !== current) return;
      onDrop(dropTargetAt(zones, atX, atY));
    },
    [onDrop],
  );

  const cancel = useCallback(() => end(), [end]);

  return { lifted, enabled: !busy, x, y, dx, dy, active, ref, lift, release, cancel, onDrop };
}

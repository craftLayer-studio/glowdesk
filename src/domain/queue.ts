import { MINUTE_MS } from "./time";

export type QueueStatus = "waiting" | "in_chair" | "done" | "left";

export interface QueueItem {
  id: string;
  status: QueueStatus;
  joinedAt: number;
  durationMin: number;
  /** When the client sat down; null while waiting. */
  startedAt: number | null;
}

const TRANSITIONS: Record<QueueStatus, readonly QueueStatus[]> = {
  waiting: ["in_chair", "left"],
  in_chair: ["done", "left"],
  done: [],
  left: [],
};

export function canMoveQueue(from: QueueStatus, to: QueueStatus): boolean {
  return TRANSITIONS[from].includes(to);
}

/** Waiting entries in turn order (first come, first served). */
export function waitingOrder<T extends QueueItem>(items: readonly T[]): T[] {
  return items
    .filter((i) => i.status === "waiting")
    .sort((a, b) => a.joinedAt - b.joinedAt || a.id.localeCompare(b.id));
}

/** A chair is stale after this many times the service time... */
export const STALE_CHAIR_FACTOR = 1.5;
/** ...but never before this many minutes, so short services do not trip it. */
export const STALE_CHAIR_MIN_MINUTES = 20;

/** Someone has been in the chair so long that staff probably forgot to check them out (estimate). */
export function isStaleChair(item: QueueItem, now: number): boolean {
  if (item.status !== "in_chair" || item.startedAt === null) return false;
  const minutes = (now - item.startedAt) / MINUTE_MS;
  return minutes > item.durationMin * STALE_CHAIR_FACTOR && minutes >= STALE_CHAIR_MIN_MINUTES;
}

export interface QueuePosition {
  /** 1-based place in line, or null when not waiting. */
  position: number | null;
  /** Estimated minutes until this client is called (estimate), or null when it cannot be known. */
  etaMin: number | null;
}

/**
 * Position of `id` in the walk-in line and a rough wait estimate:
 * total service minutes of everyone ahead, shared across the stylists on the floor.
 * With a stale chair the estimate would be wrong, so only the position is given.
 */
export function queuePosition(items: readonly QueueItem[], id: string, stylistsOnFloor: number, now: number): QueuePosition {
  const line = waitingOrder(items);
  const idx = line.findIndex((i) => i.id === id);
  if (idx === -1) return { position: null, etaMin: null };
  if (items.some((i) => isStaleChair(i, now))) return { position: idx + 1, etaMin: null };
  const aheadMinutes = line.slice(0, idx).reduce((sum, i) => sum + i.durationMin, 0);
  const inChairMinutes = items.filter((i) => i.status === "in_chair").reduce((s, i) => s + i.durationMin, 0) / 2;
  const chairs = Math.max(1, stylistsOnFloor);
  return { position: idx + 1, etaMin: Math.round((aheadMinutes + inChairMinutes) / chairs) };
}

import { describe, expect, it } from "vitest";
import { canMoveQueue, isStaleChair, queuePosition, waitingOrder, type QueueItem } from "./queue";

const MIN = 60_000;

const items: QueueItem[] = [
  { id: "c", status: "waiting", joinedAt: 30, durationMin: 30, startedAt: null },
  { id: "a", status: "waiting", joinedAt: 10, durationMin: 20, startedAt: null },
  { id: "x", status: "in_chair", joinedAt: 5, durationMin: 40, startedAt: 10 },
  { id: "b", status: "waiting", joinedAt: 20, durationMin: 40, startedAt: null },
  { id: "d", status: "left", joinedAt: 1, durationMin: 30, startedAt: null },
];

describe("walk-in queue", () => {
  it("orders the waiting line first come, first served", () => {
    expect(waitingOrder(items).map((i) => i.id)).toEqual(["a", "b", "c"]);
  });
  it("gives a position and a wait estimate shared across stylists", () => {
    expect(queuePosition(items, "a", 2, 20 * MIN)).toEqual({ position: 1, etaMin: 10 });
    expect(queuePosition(items, "c", 2, 20 * MIN)).toEqual({ position: 3, etaMin: 40 });
    expect(queuePosition(items, "x", 2, 20 * MIN)).toEqual({ position: null, etaMin: null });
  });
  it("calls a chair stale after 1.5 times the service time, and never before 20 minutes", () => {
    const chair = (durationMin: number): QueueItem => ({ id: "x", status: "in_chair", joinedAt: 0, durationMin, startedAt: 0 });
    expect(isStaleChair(chair(40), 60 * MIN)).toBe(false);
    expect(isStaleChair(chair(40), 61 * MIN)).toBe(true);
    expect(isStaleChair(chair(10), 19 * MIN)).toBe(false);
    expect(isStaleChair(chair(10), 20 * MIN)).toBe(true);
    expect(isStaleChair({ ...chair(10), startedAt: null }, 500 * MIN)).toBe(false);
    expect(isStaleChair({ ...chair(10), status: "waiting" }, 500 * MIN)).toBe(false);
  });
  it("keeps the position but hides the time while any chair is stale", () => {
    expect(queuePosition(items, "c", 2, 61 * MIN)).toEqual({ position: 3, etaMin: null });
  });
  it("only allows forward moves", () => {
    expect(canMoveQueue("waiting", "in_chair")).toBe(true);
    expect(canMoveQueue("done", "waiting")).toBe(false);
    expect(canMoveQueue("waiting", "done")).toBe(false);
  });
});

import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));

import { onePerPeriod } from "./invoiced-history";

const d = (s: string) => new Date(`${s}T00:00:00Z`);

describe("onePerPeriod", () => {
  it("keeps one report per month, preferring the latest review", () => {
    const ids = onePerPeriod([
      { id: 1, periodStart: d("2026-03-01"), reviewedAt: d("2026-04-05") },
      { id: 2, periodStart: d("2026-03-01"), reviewedAt: d("2026-04-09") },
      { id: 3, periodStart: d("2026-04-01"), reviewedAt: d("2026-05-03") },
    ]);
    expect(ids.sort()).toEqual([2, 3]);
  });

  it("breaks ties (or missing review dates) by the higher id", () => {
    const ids = onePerPeriod([
      { id: 7, periodStart: d("2026-03-01"), reviewedAt: null },
      { id: 4, periodStart: d("2026-03-01"), reviewedAt: null },
    ]);
    expect(ids).toEqual([7]);
  });
});

describe("onePerPeriod by month", () => {
  it("collapses copies of the same month that start on different days", () => {
    const ids = onePerPeriod([
      { id: 1, periodStart: d("2026-03-01"), reviewedAt: d("2026-04-05") },
      { id: 2, periodStart: d("2026-03-02"), reviewedAt: d("2026-04-09") },
    ]);
    expect(ids).toEqual([2]);
  });
});

import { describe, expect, it } from "vitest";
import { compareNullsLast, overEstimateMinutes, ticketProgress } from "./ticket-progress";

describe("ticketProgress", () => {
  it("adds previously invoiced hours to this month before comparing", () => {
    // The PCM2-350 case: 0.3 h this month, 2.0 h estimate. Alone it looks
    // like 1.7 h left; with 1.8 h invoiced earlier it is 0.1 h over.
    const p = ticketProgress({
      workedMinutes: 18,
      previousMinutes: 108,
      estimatedSeconds: 2 * 3600,
    });
    expect(p.cumulativeMinutes).toBe(126);
    expect(p.remainingMinutes).toBe(-6);
    expect(p.status).toBe("on");
  });

  it("classifies under / on / over / way-over", () => {
    const at = (cum: number) =>
      ticketProgress({ workedMinutes: cum, previousMinutes: 0, estimatedSeconds: 6000 }).status;
    // estimate = 100 min
    expect(at(89)).toBe("under");
    expect(at(90)).toBe("on");
    expect(at(110)).toBe("on");
    expect(at(111)).toBe("over");
    expect(at(150)).toBe("over");
    expect(at(151)).toBe("way-over");
  });

  it("treats a missing or zero estimate as no estimate", () => {
    for (const est of [null, 0]) {
      const p = ticketProgress({ workedMinutes: 60, previousMinutes: 30, estimatedSeconds: est });
      expect(p.status).toBe("no-estimate");
      expect(p.ratio).toBeNull();
      expect(p.cumulativeMinutes).toBe(90);
      expect(overEstimateMinutes(p)).toBeNull();
    }
  });

  it("sort key is positive when over", () => {
    const p = ticketProgress({ workedMinutes: 90, previousMinutes: 60, estimatedSeconds: 7200 });
    expect(overEstimateMinutes(p)).toBe(30);
  });
});

describe("compareNullsLast", () => {
  it("never returns NaN and keeps nulls last in both directions", () => {
    const vals = [3, null, -2, null, 10];
    const asc = [...vals].sort((a, b) => compareNullsLast(a, b, "asc"));
    const desc = [...vals].sort((a, b) => compareNullsLast(a, b, "desc"));
    expect(asc).toEqual([-2, 3, 10, null, null]);
    expect(desc).toEqual([10, 3, -2, null, null]);
    expect(compareNullsLast(null, null, "desc")).toBe(0);
  });
});

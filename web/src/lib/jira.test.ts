import { describe, expect, it } from "vitest";
import { estimateFromFields } from "./jira";

describe("estimateFromFields", () => {
  it("uses the ticket's own original estimate when set", () => {
    expect(
      estimateFromFields({ timeoriginalestimate: 7200, aggregatetimeoriginalestimate: 18000 }),
    ).toBe(7200);
  });

  it("falls back to the subtask aggregate for parents without their own estimate", () => {
    expect(
      estimateFromFields({ timeoriginalestimate: null, aggregatetimeoriginalestimate: 18000 }),
    ).toBe(18000);
    expect(
      estimateFromFields({ timeoriginalestimate: 0, aggregatetimeoriginalestimate: 18000 }),
    ).toBe(18000);
  });

  it("returns null when neither is set", () => {
    expect(estimateFromFields({})).toBeNull();
    expect(estimateFromFields(undefined)).toBeNull();
  });
});

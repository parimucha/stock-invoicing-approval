import { describe, expect, it } from "vitest";
import { jiraKeysFromEntry, sumMinutesByJiraKey } from "./productive";

describe("jiraKeysFromEntry", () => {
  it("prefers the native jira_issue_id field over the note", () => {
    expect(jiraKeysFromEntry({ jira_issue_id: "PCM2-1", note: "PCM2-2" })).toEqual(["PCM2-1"]);
  });

  it("falls back to keys found in the note, deduplicated, HTML stripped", () => {
    expect(
      jiraKeysFromEntry({ note: "<p>PCM2-350&nbsp;and SAPS-12, again PCM2-350</p>" }),
    ).toEqual(["PCM2-350", "SAPS-12"]);
  });

  it("returns nothing for notes without keys", () => {
    expect(jiraKeysFromEntry({ note: "standup" })).toEqual([]);
    expect(jiraKeysFromEntry({ note: null })).toEqual([]);
  });
});

describe("sumMinutesByJiraKey", () => {
  it("sums per key and splits multi-key notes evenly", () => {
    const totals = sumMinutesByJiraKey([
      { time: 60, jira_issue_id: "AB-1" },
      { time: 30, note: "AB-1 BC-2" },
      { time: 15, note: "no key" },
      { time: 0, jira_issue_id: "AB-1" },
    ]);
    expect(Object.fromEntries(totals)).toEqual({ "AB-1": 75, "BC-2": 15 });
  });
});

/**
 * Where a JIRA ticket stands against its estimate, from the client's point of
 * view: hours invoiced in earlier months + hours in this report, compared to
 * the JIRA original estimate.
 *
 * "Previously invoiced" comes from approved items on earlier approved reports
 * in this app (see invoiced-history.ts), so months invoiced before the app
 * existed are not counted.
 */

export type ProgressStatus = "no-estimate" | "under" | "on" | "over" | "way-over";

export type TicketProgress = {
  thisMonthMinutes: number;
  previousMinutes: number;
  /** previous + this month */
  cumulativeMinutes: number;
  estimateMinutes: number | null;
  /** cumulative / estimate, e.g. 1.15 for 15 % over. null without estimate. */
  ratio: number | null;
  /** estimate − cumulative; negative when over. null without estimate. */
  remainingMinutes: number | null;
  status: ProgressStatus;
};

/** Within ±10 % of the estimate counts as "on estimate". */
const ON_ESTIMATE_BAND = 0.1;
/** Above 150 % of the estimate the overrun is flagged red, not amber. */
const WAY_OVER_RATIO = 1.5;

export function ticketProgress({
  workedMinutes,
  previousMinutes,
  estimatedSeconds,
}: {
  workedMinutes: number;
  previousMinutes: number;
  estimatedSeconds: number | null;
}): TicketProgress {
  const cumulativeMinutes = workedMinutes + previousMinutes;
  const estimateMinutes =
    estimatedSeconds != null && estimatedSeconds > 0 ? estimatedSeconds / 60 : null;

  if (estimateMinutes == null) {
    return {
      thisMonthMinutes: workedMinutes,
      previousMinutes,
      cumulativeMinutes,
      estimateMinutes: null,
      ratio: null,
      remainingMinutes: null,
      status: "no-estimate",
    };
  }

  const ratio = cumulativeMinutes / estimateMinutes;
  const status: ProgressStatus =
    ratio > WAY_OVER_RATIO
      ? "way-over"
      : ratio > 1 + ON_ESTIMATE_BAND
        ? "over"
        : ratio >= 1 - ON_ESTIMATE_BAND
          ? "on"
          : "under";

  return {
    thisMonthMinutes: workedMinutes,
    previousMinutes,
    cumulativeMinutes,
    estimateMinutes,
    ratio,
    remainingMinutes: estimateMinutes - cumulativeMinutes,
    status,
  };
}

/**
 * Sort comparator for nullable numbers: nulls (no estimate) always go last,
 * in either direction, and it never returns NaN.
 */
export function compareNullsLast(
  x: number | null,
  y: number | null,
  direction: "asc" | "desc",
): number {
  if (x == null && y == null) return 0;
  if (x == null) return 1;
  if (y == null) return -1;
  return direction === "asc" ? x - y : y - x;
}

/**
 * Sort key for "over / under budget" sorting: cumulative minus estimate.
 * null for tickets without an estimate.
 */
export function overEstimateMinutes(p: TicketProgress): number | null {
  return p.remainingMinutes == null ? null : -p.remainingMinutes;
}

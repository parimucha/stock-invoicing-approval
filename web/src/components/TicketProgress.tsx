import { minutesToHours } from "@/lib/format";
import { ticketProgress, type ProgressStatus, type TicketProgress as Progress } from "@/lib/ticket-progress";

type Props = {
  workedMinutes: number;
  /** Minutes invoiced on earlier approved reports for this ticket. */
  previousMinutes: number;
  estimatedSeconds: number | null;
  /** Lifetime logged minutes from Productive, capped at the report's period end. */
  totalWorkedMinutes: number | null;
  /** Compact = admin table cell: smaller text and a thinner bar. */
  compact?: boolean;
  className?: string;
};

const SEGMENT_TONE: Record<ProgressStatus, string> = {
  "no-estimate": "bg-emerald-500",
  under: "bg-emerald-500",
  on: "bg-emerald-500",
  over: "bg-amber-500",
  "way-over": "bg-red-500",
};

const STATUS_TONE: Record<ProgressStatus, string> = {
  "no-estimate": "text-neutral-500",
  under: "text-neutral-600",
  on: "text-emerald-700",
  over: "text-amber-700",
  "way-over": "text-red-700",
};

/**
 * Whole-ticket view: earlier invoiced months + this month, against the JIRA
 * estimate. Shown for JIRA items only; PM items have no ticket to track.
 */
export function TicketProgress({
  workedMinutes,
  previousMinutes,
  estimatedSeconds,
  totalWorkedMinutes,
  compact = false,
  className = "",
}: Props) {
  const p = ticketProgress({ workedMinutes, previousMinutes, estimatedSeconds });
  const text = compact ? "text-[11px]" : "text-xs";

  return (
    <div className={`${text} space-y-1 ${className}`}>
      <div className="text-neutral-700 whitespace-nowrap">
        {p.estimateMinutes != null ? (
          <>
            <span className="font-semibold">{minutesToHours(p.cumulativeMinutes)} h</span> of{" "}
            {minutesToHours(p.estimateMinutes)} h estimate
          </>
        ) : (
          <>
            <span className="font-semibold">{minutesToHours(p.cumulativeMinutes)} h</span>{" "}
            so far · no estimate
          </>
        )}
      </div>

      {p.estimateMinutes != null && <ProgressBar p={p} compact={compact} />}

      {p.previousMinutes > 0 && (
        <div className="text-neutral-500 whitespace-nowrap flex items-center justify-end gap-2">
          <Legend swatch="bg-neutral-400" label={`earlier ${minutesToHours(p.previousMinutes)} h`} />
          <Legend
            swatch={SEGMENT_TONE[p.status]}
            label={`this month ${minutesToHours(p.thisMonthMinutes)} h`}
          />
        </div>
      )}

      {p.status !== "no-estimate" && (
        <div className={`font-medium whitespace-nowrap ${STATUS_TONE[p.status]}`}>
          {statusLabel(p)}
        </div>
      )}

      {totalWorkedMinutes != null && totalWorkedMinutes !== p.cumulativeMinutes && (
        <div
          className="text-neutral-400 whitespace-nowrap"
          title="All time logged on this JIRA ticket in Productive up to the end of this report's period, including time not invoiced through this app (e.g. deferred or before the app existed)."
        >
          {minutesToHours(totalWorkedMinutes)} h logged in total
        </div>
      )}
    </div>
  );
}

function ProgressBar({ p, compact }: { p: Progress; compact: boolean }) {
  const est = p.estimateMinutes ?? 0;
  const max = Math.max(p.cumulativeMinutes, est, 1);
  const prevPct = (p.previousMinutes / max) * 100;
  const thisPct = (p.thisMonthMinutes / max) * 100;
  const estPct = (est / max) * 100;

  const title =
    `Earlier invoiced ${minutesToHours(p.previousMinutes)} h + this month ` +
    `${minutesToHours(p.thisMonthMinutes)} h = ${minutesToHours(p.cumulativeMinutes)} h ` +
    `of ${minutesToHours(est)} h estimate`;

  return (
    <div
      className={`relative ${compact ? "h-2" : "h-2.5"} rounded bg-neutral-100`}
      title={title}
      role="img"
      aria-label={title}
    >
      <div className="absolute inset-0 overflow-hidden rounded">
        <div
          className="absolute inset-y-0 left-0 bg-neutral-400"
          style={{ width: `${prevPct}%` }}
        />
        <div
          className={`absolute inset-y-0 ${SEGMENT_TONE[p.status]}`}
          style={{ left: `${prevPct}%`, width: `${thisPct}%` }}
        />
      </div>
      {/* Estimate marker: sits at 100 % of the estimate, so the bar visibly
          runs past it when the ticket is over. */}
      <div
        className="absolute -top-0.5 -bottom-0.5 w-0.5 bg-neutral-800"
        style={{ left: `calc(${estPct}% - 1px)` }}
      />
    </div>
  );
}

function Legend({ swatch, label }: { swatch: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1">
      <span className={`inline-block h-2 w-2 rounded-sm ${swatch}`} />
      {label}
    </span>
  );
}

function statusLabel(p: Progress): string {
  const remaining = p.remainingMinutes ?? 0;
  const pct = Math.round((p.ratio ?? 0) * 100);
  switch (p.status) {
    case "under":
      return `${minutesToHours(remaining)} h left`;
    case "on":
      return "On estimate";
    case "over":
    case "way-over":
      return `${minutesToHours(-remaining)} h over (${pct} %)`;
    default:
      return "";
  }
}

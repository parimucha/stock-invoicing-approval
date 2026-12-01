"use client";

import { useActionState } from "react";
import { refreshJiraStatuses, type RefreshStatusesResult } from "./actions";

type Props = {
  reportId: number;
};

export function RefreshStatusesButton({ reportId }: Props) {
  const [state, action, pending] = useActionState<RefreshStatusesResult | null, FormData>(
    refreshJiraStatuses,
    null,
  );

  return (
    <form action={action} className="flex items-center gap-3 flex-wrap">
      <input type="hidden" name="reportId" value={reportId} />
      <button
        type="submit"
        disabled={pending}
        className="border border-neutral-300 rounded px-3 py-1.5 text-sm hover:bg-neutral-50 disabled:opacity-60"
      >
        {pending ? "Refreshing from JIRA…" : "Refresh JIRA statuses & estimates"}
      </button>
      {state && <ResultText state={state} />}
    </form>
  );
}

function ResultText({ state }: { state: RefreshStatusesResult }) {
  if (!state.ok) {
    return (
      <span className="text-xs text-red-700" role="alert">
        {state.error}
      </span>
    );
  }
  if (state.keysQueried === 0) {
    return <span className="text-xs text-neutral-500">No JIRA items in this report.</span>;
  }
  const parts = [
    `${state.updated} statuses updated`,
    `${state.estimatesUpdated} estimates updated`,
    `${state.unchanged} already current`,
  ];
  if (state.missingFromJira > 0) {
    parts.push(`${state.missingFromJira} not in JIRA`);
  }
  return (
    <span className="text-xs text-green-700">✓ {parts.join(" · ")}</span>
  );
}

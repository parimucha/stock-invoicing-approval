import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { projectsForReport } from "@/lib/projects";
import { formatCzk, minutesToCzk, minutesToHours } from "@/lib/format";
import { getJiraBaseUrl } from "@/lib/jira";
import { previouslyInvoicedMinutesByKey } from "@/lib/invoiced-history";
import { reopenReview, saveReviewerNote, signOff } from "./actions";
import { ReviewItems } from "./ReviewItems";
import { PendingButton } from "@/components/PendingButton";
import { HelpButton } from "@/components/HelpButton";

export default async function ReviewPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;

  const report = await prisma.report.findUnique({
    where: { magicToken: token },
    include: {
      items: {
        where: { internal: false },
        orderBy: [{ workedMinutes: "desc" }],
        include: { assignments: true },
      },
    },
  });
  if (!report) notFound();

  // Bump status from `sent` → `under_review` on first visit (lazy).
  if (report.status === "sent") {
    await prisma.report.update({
      where: { id: report.id },
      data: { status: "under_review" },
    });
    report.status = "under_review";
  }

  const projects = await projectsForReport(report.id);
  const exportPresets = await prisma.exportPreset.findMany({
    orderBy: { name: "asc" },
  });
  // Reports aren't linked to a client yet (see Client in schema.prisma); with a
  // single seeded client, link back to its dashboard listing every report.
  const client = await prisma.client.findFirst({ orderBy: { createdAt: "asc" } });
  const locked = report.status === "approved" || report.status === "rejected";
  const pendingCount = report.items.reduce(
    (n, i) => (i.approval === "pending" ? n + 1 : n),
    0,
  );
  const totalMinutes = report.items.reduce((s, i) => s + i.workedMinutes, 0);
  const totalCost = minutesToCzk(totalMinutes, report.hourlyRateCzk);
  const jiraBaseUrl = getJiraBaseUrl();
  const previousMinutesByKey = await previouslyInvoicedMinutesByKey({
    id: report.id,
    periodStart: report.periodStart,
    jiraKeys: report.items.flatMap((i) => (i.jiraKey ? [i.jiraKey] : [])),
  });

  return (
    <div className="min-h-screen bg-neutral-50">
      <header className="bg-white border-b border-neutral-200">
        <div className="max-w-6xl mx-auto px-6 py-4">
          {client && (
            <Link
              href={`/client/${client.magicToken}`}
              className="inline-block mb-1 text-sm text-neutral-500 hover:underline"
            >
              ← All {client.name} reports
            </Link>
          )}
          <div className="flex items-center justify-between">
            <div>
              <h1 className="text-xl font-semibold">Stock invoicing — {report.label}</h1>
              <p className="text-sm text-neutral-600">
                {report.periodStart.toISOString().slice(0, 10)} →{" "}
                {report.periodEnd.toISOString().slice(0, 10)} · {report.items.length} items ·{" "}
                {minutesToHours(totalMinutes)} h
                {totalCost != null && <> · {formatCzk(totalCost)}</>}
              </p>
            </div>
            <div className="flex items-center gap-3">
              <HelpButton title="How to review this report">
                <ReviewHelpContent />
              </HelpButton>
              <StatusBadge status={report.status} />
            </div>
          </div>
          {locked && (
            <p className="mt-3 text-sm text-amber-700 bg-amber-50 border border-amber-200 rounded px-3 py-2">
              This report has been {report.status}. It&apos;s now read-only.
            </p>
          )}
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-6 py-6 space-y-8">
        <ReviewItems
          items={report.items}
          projects={projects}
          token={token}
          locked={locked}
          jiraBaseUrl={jiraBaseUrl}
          hourlyRateCzk={report.hourlyRateCzk}
          previousMinutesByKey={previousMinutesByKey}
        />

        {!locked && (
          <section className="bg-white border border-neutral-200 rounded-lg p-5 space-y-4">
            <h2 className="text-lg font-semibold">Overall note for PORTA (optional)</h2>
            <form action={saveReviewerNote} className="space-y-3">
              <input type="hidden" name="token" value={token} />
              <textarea
                name="note"
                defaultValue={report.reviewerNote ?? ""}
                rows={4}
                className="w-full border border-neutral-300 rounded px-3 py-2 text-sm"
                placeholder="Any overall comment for the whole report…"
              />
              <PendingButton
                className="bg-neutral-900 text-white rounded px-3 py-1.5 text-sm hover:bg-neutral-800"
                pendingLabel="Saving…"
              >
                Save note
              </PendingButton>
            </form>
          </section>
        )}

        <section className="bg-white border border-neutral-200 rounded-lg p-5 space-y-3">
          <h2 className="text-lg font-semibold">Sign off</h2>
          {locked ? (
            <div className="space-y-3">
              <p className="text-sm">
                You have {report.status} this report on{" "}
                {report.reviewedAt?.toLocaleString() ?? "—"}.
              </p>
              {report.status === "approved" && (
                <div className="space-y-2">
                  <form
                    method="get"
                    action={`/review/${token}/export`}
                    className="flex flex-wrap items-center gap-2"
                  >
                    <select
                      name="preset"
                      className="border border-neutral-300 rounded px-2 py-1 text-sm"
                    >
                      <option value="">Default (FR/GER)</option>
                      {exportPresets.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                    <button className="bg-neutral-900 text-white rounded px-4 py-2 text-sm hover:bg-neutral-800">
                      Export to Excel
                    </button>
                  </form>
                  <a
                    href={`/review/${token}/export-presets`}
                    className="inline-block text-sm text-neutral-500 hover:underline"
                  >
                    Manage export presets →
                  </a>
                </div>
              )}
              <form action={reopenReview}>
                <input type="hidden" name="token" value={token} />
                <PendingButton
                  className="border border-neutral-300 rounded px-3 py-1.5 text-sm hover:bg-neutral-50"
                  pendingLabel="Reopening…"
                >
                  Reopen for review
                </PendingButton>
                <p className="text-xs text-neutral-500 mt-1.5">
                  Undo your sign-off and continue editing. Your item decisions are kept.
                </p>
              </form>
            </div>
          ) : (
            <div className="space-y-3">
              {pendingCount > 0 && (
                <p
                  role="alert"
                  className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded px-3 py-2"
                >
                  <strong>
                    {pendingCount} item{pendingCount === 1 ? "" : "s"} still pending.
                  </strong>{" "}
                  Approve or reject each one before approving the report —
                  pending items don&apos;t get billed.
                </p>
              )}
              <div className="flex flex-wrap gap-3">
                <form action={signOff}>
                  <input type="hidden" name="token" value={token} />
                  <input type="hidden" name="decision" value="approved" />
                  <PendingButton
                    disabled={pendingCount > 0}
                    className="bg-green-600 text-white rounded px-4 py-2 text-sm hover:bg-green-700 disabled:bg-neutral-300 disabled:hover:bg-neutral-300 disabled:cursor-not-allowed"
                    pendingLabel="Approving…"
                    title={
                      pendingCount > 0
                        ? `Resolve ${pendingCount} pending item${pendingCount === 1 ? "" : "s"} first`
                        : undefined
                    }
                  >
                    Approve report
                  </PendingButton>
                </form>
                <form action={signOff}>
                  <input type="hidden" name="token" value={token} />
                  <input type="hidden" name="decision" value="rejected" />
                  <PendingButton
                    className="bg-red-600 text-white rounded px-4 py-2 text-sm hover:bg-red-700"
                    pendingLabel="Rejecting…"
                  >
                    Reject report
                  </PendingButton>
                </form>
                <p className="text-xs text-neutral-500 self-center">
                  After sign-off the report is locked.
                </p>
              </div>
            </div>
          )}
        </section>
      </main>
    </div>
  );
}

function ReviewHelpContent() {
  return (
    <>
      <section>
        <h3 className="font-semibold mb-1">What this is</h3>
        <p>
          PORTA prepared this report with all the work done on your account last
          month. You review each item — approve what&apos;s correct, adjust the
          project assignment when needed, and sign off when you&apos;re ready.
          PORTA invoices based on your approval.
        </p>
      </section>

      <section>
        <h3 className="font-semibold mb-1">Invoice overview</h3>
        <p>
          Per-project totals based on current assignments — but only for items
          you&apos;ve <strong>approved</strong>. Items assigned to multiple
          projects are split evenly across them.{" "}
          <strong>PM share</strong> shows how much of the invoiceable time was
          project management — it must stay within the 20% cap (green / red
          indicator). Click the section header to collapse it when you need
          more screen space; the headline totals stay visible either way.
        </p>
      </section>

      <section>
        <h3 className="font-semibold mb-1">Pending and rejected sections</h3>
        <p>
          Items you haven&apos;t approved yet appear in the amber{" "}
          <strong>Pending your review</strong> card; items you rejected appear
          in the red <strong>Rejected by client</strong> card. Neither
          contributes to the invoice total above until approved. The cards
          disappear once empty.
        </p>
      </section>

      <section>
        <h3 className="font-semibold mb-1">Item cards</h3>
        <ul className="list-disc pl-5 space-y-1">
          <li>
            The code at the top (e.g.{" "}
            <code className="bg-neutral-100 px-1 rounded">PCM2-184</code>) is the
            JIRA ticket — click it to open. Items tagged <strong>PM</strong> are
            project-management work with no ticket.
          </li>
          <li>
            <strong>This month</strong> (top right) is the time and cost you
            are approving in this report.
          </li>
          <li>
            <strong>Whole ticket</strong> shows the ticket against its JIRA
            estimate: hours already invoiced in earlier months (grey) plus
            this month (coloured), with a black marker at the estimate. Below
            it you see how much is left, &ldquo;On estimate&rdquo; (within
            10&nbsp;%), or how far over it went (amber; red above 150&nbsp;%).
            &ldquo;Earlier&rdquo; only counts months approved in this app.
          </li>
          <li>
            <strong>h logged in total</strong> appears when PORTA&apos;s
            records for the ticket differ from what has been invoiced — for
            example time from before this app existed, or work deferred to a
            later month. It is for reference only and is not billed here.
          </li>
          <li>
            A blue <strong>Note from PORTA</strong> box means PORTA added
            context for this item — read only.
          </li>
          <li>
            <strong>Projects</strong> — tick the project(s) this item should
            bill to. Multiple ticks split the hours evenly, and the item then
            also appears as a read-only row in each shared project group
            below (click <em>edit ↑</em> to jump back to the editable card).
            Once you approve an item the checkboxes lock; switch the item
            back to Pending if you need to change the billing split.
          </li>
          <li>
            <strong>Approve / Reject / Pending</strong> — your decision per
            item, with an optional comment for PORTA.
          </li>
        </ul>
        <p className="mt-2 text-neutral-600">
          Everything saves automatically as you click or type.
        </p>
      </section>

      <section>
        <h3 className="font-semibold mb-1">Filter, sort and group</h3>
        <p>
          The toolbar sticks to the top as you scroll. Search by key /
          summary / label, filter by approval status, source (JIRA / PM), or
          a specific project, and sort by worked hours, over- or
          under-budget, or JIRA key. <strong>Group by</strong> switches the
          layout between Project (default), Status, Source, or Flat.{" "}
          <strong>Hide approved</strong> focuses the view on what still
          needs attention; project groups whose items are all approved
          auto-collapse for the same reason. When any filter is active, an{" "}
          <em>Active</em> row shows the running filters and a{" "}
          <strong>Clear all</strong> button. Result count includes the
          total hours and cost of the filtered slice.
        </p>
      </section>

      <section>
        <h3 className="font-semibold mb-1">Sign off</h3>
        <p>
          When you&apos;re done, hit <strong>Approve report</strong> or{" "}
          <strong>Reject report</strong> at the bottom. The report locks. If
          you change your mind, click <strong>Reopen for review</strong> in the
          same section to unlock and edit again.
        </p>
      </section>

      <section>
        <h3 className="font-semibold mb-1">Questions?</h3>
        <p>
          Leave an <strong>Overall note for PORTA</strong> (above the sign-off
          buttons) for anything that doesn&apos;t fit a specific item — or
          reach out to PORTA directly.
        </p>
      </section>
    </>
  );
}

function StatusBadge({ status }: { status: string }) {
  const styles: Record<string, string> = {
    draft: "bg-neutral-100 text-neutral-700",
    sent: "bg-blue-50 text-blue-700",
    under_review: "bg-amber-50 text-amber-700",
    approved: "bg-green-50 text-green-700",
    rejected: "bg-red-50 text-red-700",
  };
  return (
    <span
      className={`rounded px-2 py-1 text-xs font-medium ${styles[status] ?? "bg-neutral-100"}`}
    >
      {status.replace("_", " ")}
    </span>
  );
}

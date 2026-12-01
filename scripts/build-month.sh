#!/usr/bin/env bash
# Runs the whole monthly ingestion (scripts/README.md steps 1–5) for one month.
#
# Usage: scripts/build-month.sh <YYYY-MM> [dealId]
#
# - Finds the month's Productive deal by its start date unless dealId is given.
# - Archives an existing data/<YYYY-MM>/{raw,report.json} to prev-<today>[-N]/.
# - Pulls entries (wide date window), JIRA issues, lifetime totals; builds
#   report.json; prints a reconciliation + invoicing summary.
# Never uploads — that stays a manual step at /admin/upload.
set -euo pipefail

MONTH=${1:?usage: scripts/build-month.sh <YYYY-MM> [dealId]}
[[ $MONTH =~ ^[0-9]{4}-[0-9]{2}$ ]] || { echo "month must be YYYY-MM" >&2; exit 1; }

cd "$(dirname "$0")/.."
set -a; . ./.env; set +a
COMPANY=${PRODUCTIVE_STOCK_COMPANY_ID:-1055199}

START="$MONTH-01"
END=$(node -e 'const [y,m]=process.argv[1].split("-").map(Number);console.log(new Date(Date.UTC(y,m,0)).toISOString().slice(0,10))' "$MONTH")
YEAR=${MONTH%-*}
WIDE_BEFORE="$((YEAR + 1))-12-31"
BUDGET="stock.cz_design&development (${MONTH/-//})"

api() {
  curl -sf -H "X-Auth-Token: $PRODUCTIVE_API_TOKEN" -H "X-Organization-Id: $PRODUCTIVE_ORG_ID" \
    "https://api.productive.io/api/v2/$1"
}

DEAL=${2:-}
if [[ -z $DEAL ]]; then
  DEAL=$(api "deals?filter%5Bcompany_id%5D=$COMPANY&page%5Bsize%5D=50&sort=-date" |
    node -e 'const s=process.argv[1];const d=JSON.parse(require("fs").readFileSync(0)).data.filter(x=>x.attributes.date===s);
      if(d.length!==1){console.error(`expected 1 deal starting ${s}, found ${d.length}: ${d.map(x=>x.id).join(", ")}`);process.exit(1)}
      console.log(d[0].id)' "$START")
fi
api "deals/$DEAL" | node -e 'const d=JSON.parse(require("fs").readFileSync(0)).data.attributes;
  console.log(`Deal ${process.argv[1]}: ${d.name} ${d.date} → ${d.end_date} | worked ${d.worked_time} min`)' "$DEAL"

DIR="data/$MONTH"
if [[ -e $DIR/report.json || -e $DIR/raw ]]; then
  ARCH="$DIR/prev-$(date +%F)"; n=1
  while [[ -e $ARCH ]]; do n=$((n + 1)); ARCH="$DIR/prev-$(date +%F)-$n"; done
  mkdir -p "$ARCH"
  [[ -e $DIR/raw ]] && mv "$DIR/raw" "$ARCH/"
  [[ -e $DIR/report.json ]] && mv "$DIR/report.json" "$ARCH/"
  echo "Archived previous build to $ARCH"
fi
mkdir -p "$DIR/raw"

echo "── 1. Productive entries"
node scripts/pull-productive-entries.js "$DEAL" 2025-01-01 "$WIDE_BEFORE" "$DIR/raw/productive-entries.json"
echo "── 3. JIRA issues"
node scripts/pull-jira-issues.js "$DIR/raw/jira-issues.json" --from-entries "$DIR/raw/productive-entries.json"
echo "── 4. Lifetime totals"
node scripts/pull-productive-totals.js --before "$END" "$COMPANY" "$DIR/raw/productive-totals.json" 2>&1 | tail -1
echo "── 5. Build report"
node scripts/build-report.js "$DIR" "$START" "$END" "$BUDGET"

DEAL_MIN=$(api "deals/$DEAL" | node -e 'console.log(JSON.parse(require("fs").readFileSync(0)).data.attributes.worked_time)')
echo "── Summary"
node scripts/summarize-month.js "$DIR" "$DEAL_MIN"

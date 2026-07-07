import type { LabReport, LabReportRow } from "../probes/types.ts";

export function renderMarkdownReport(report: LabReport): string {
  const lines = [
    "# Fingerprint Lab Report",
    "",
    `Status: ${report.status.toUpperCase()}`,
    "",
    "| Browser | Extension Build | Origin | Surface | Probe | World | Baseline Hash | With-Extension Hash | Expected Changed | Actual Changed | Stability | Notes |",
    "|---|---|---|---|---|---|---|---|---|---|---|---|"
  ];

  for (const row of report.rows) {
    lines.push(renderRow(row));
  }

  lines.push("");
  return `${lines.join("\n")}`;
}

function renderRow(row: LabReportRow): string {
  return [
    row.browserVersion,
    row.extensionBuildId,
    row.origin,
    row.surface,
    row.probe,
    row.world,
    row.baselineHash,
    row.withExtensionHash,
    String(row.expectedChanged),
    String(row.actualChanged),
    row.stabilityRate.toFixed(2),
    row.notes
  ].map(escapeCell).join("|").replace(/^/, "|").concat("|");
}

function escapeCell(value: string): string {
  return value
    .replaceAll("\\", "\\\\")
    .replaceAll("\r", " ")
    .replaceAll("\n", " ")
    .replaceAll("|", "\\|")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll("`", "\\`");
}

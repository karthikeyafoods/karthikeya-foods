"use client";
import Link from "next/link";
import { useState } from "react";
import { act, Field, Notice, Panel, Pill } from "./kit";

type Result = { row: number; channel: string; externalOrderId: string; ok: boolean; reason?: string; reference?: string };
type Outcome = { dryRun: boolean; orders: number; committed: number; rejectedRows: number; results: Result[] };

export function Imports() {
  const [csv, setCsv] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [previewed, setPreviewed] = useState<string | null>(null);

  async function run(dryRun: boolean) {
    setBusy(true);
    setError(null);
    const result = await act("/api/admin/imports", { csv, dryRun });
    setBusy(false);
    if (!result.ok) {
      setOutcome(null);
      return setError(result.message);
    }
    setOutcome(result.data as unknown as Outcome);
    setPreviewed(dryRun ? csv : null);
  }

  const good = outcome?.results.filter((row) => row.ok).length ?? 0;
  return (
    <div className="grid gap-5">
      <h1 className="text-3xl">Channel imports</h1>
      <p className="max-w-3xl text-sm text-ink-soft">
        Record phone, WhatsApp, retail counter and wholesale sales. Check first, then import. Each order is saved on its own: a bad order does not stop the good ones, and an order already imported is
        refused as a duplicate. Prices are in paise (₹129 = 12900).
      </p>
      <Panel
        title="1. Add the sales"
        actions={
          <Link href="/api/admin/imports/template" className="text-sm" prefetch={false}>
            Download the CSV template
          </Link>
        }
      >
        <div className="grid gap-3">
          <Field label="CSV file">
            <input
              type="file"
              accept=".csv,text/csv"
              className="text-sm"
              onChange={async (event) => {
                const file = event.target.files?.[0];
                if (!file) return;
                if (file.size > 2_000_000) return setError("That file is over 2 MB. Split it into smaller files.");
                setCsv(await file.text());
                setOutcome(null);
              }}
            />
          </Field>
          <Field label="Or paste CSV rows (with the header row)">
            <textarea
              className="field min-h-48 font-mono text-xs"
              value={csv}
              onChange={(event) => {
                setCsv(event.target.value);
                setOutcome(null);
              }}
              spellCheck={false}
            />
          </Field>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn btn-secondary" disabled={busy || !csv.trim()} onClick={() => run(true)}>
              {busy ? "Checking…" : "2. Check (nothing is saved)"}
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy || previewed !== csv || good === 0}
              title={previewed !== csv ? "Check the rows first" : undefined}
              onClick={() => run(false)}
            >
              3. Import {previewed === csv && outcome ? `${outcome.orders} good orders` : ""}
            </button>
          </div>
          {error ? <Notice tone="error">{error}</Notice> : null}
        </div>
      </Panel>
      {outcome ? (
        <Panel title={outcome.dryRun ? "Check result" : "Import result"}>
          <Notice tone={outcome.rejectedRows ? "error" : "ok"}>
            {outcome.dryRun
              ? `${outcome.orders} orders ready to import. ${outcome.rejectedRows} rows need fixing and will be skipped.`
              : `${outcome.committed} orders imported. ${outcome.rejectedRows} rows were skipped.`}
          </Notice>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[600px] text-left text-sm">
              <thead className="border-b border-line text-ink-soft">
                <tr>
                  <th className="py-2 pr-3">Row</th>
                  <th className="pr-3">Channel</th>
                  <th className="pr-3">Channel order</th>
                  <th className="pr-3">Result</th>
                </tr>
              </thead>
              <tbody>
                {outcome.results.map((row) => (
                  <tr key={row.row} className="border-b border-line/60 align-top">
                    <td className="py-2 pr-3 tabular-nums">{row.row}</td>
                    <td className="pr-3">{row.channel}</td>
                    <td className="pr-3 font-mono">{row.externalOrderId}</td>
                    <td className="pr-3">
                      {row.ok ? (
                        row.reference ? (
                          <Link href={`/staff/orders/${row.reference}`} className="font-mono">
                            {row.reference}
                          </Link>
                        ) : (
                          <Pill tone="good">ready</Pill>
                        )
                      ) : (
                        <span className="text-burgundy">{row.reason}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      ) : null}
    </div>
  );
}

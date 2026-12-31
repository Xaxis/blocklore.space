"use client";

import type { BipEntry } from "@blocklore/core";
import { BIP_LIST_IDS, BIP_LISTS, type BipListId } from "@blocklore/core/vocab";
import { useMemo, useState } from "react";
import Link from "@/components/Link";
import { TableWrap } from "@/components/TableWrap";
import { bipStatusTone } from "@/lib/labels";

export interface BipRow extends BipEntry {
  cites: { id: string; statement: string }[];
  /** Whether each implementation's own doc/bips.md names it, and the first version it names. */
  lists: Record<BipListId, { since: string | null } | null>;
}

/**
 * The BIP index as a table, optionally with a text and status filter (state in memory only). Each
 * BIP links to its page, which links its text at the index's commit. `label` names its scrolling
 * region; a page with several tables gives each its own (axe's landmark-unique).
 */
export function BipTable({
  rows,
  filter = false,
  label = "BIPs",
}: {
  rows: BipRow[];
  filter?: boolean;
  label?: string;
}) {
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const statuses = useMemo(() => [...new Set(rows.map((r) => r.status))].sort(), [rows]);
  const shown = rows.filter(
    (r) =>
      (!status || r.status === status) &&
      (!q ||
        `${r.n} ${r.title} ${r.layer ?? ""} ${r.type}`.toLowerCase().includes(q.toLowerCase())),
  );
  return (
    <>
      {filter && (
        <div className="toolbar" style={{ marginBottom: "var(--s4)" }}>
          <input
            type="search"
            className="input"
            style={{ maxWidth: "20rem" }}
            placeholder="Number, title or layer"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            aria-label="Filter BIPs"
          />
          <select
            className="select"
            style={{ width: "auto" }}
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            aria-label="Status"
          >
            <option value="">Every status</option>
            {statuses.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
          <span className="small muted">
            {shown.length} of {rows.length}
          </span>
        </div>
      )}
      <TableWrap label={label}>
        <table className="table bip-table">
          <thead>
            <tr>
              <th scope="col" className="num">
                BIP
              </th>
              <th scope="col">Title</th>
              <th scope="col" className="hide-phone">
                Layer
              </th>
              <th scope="col">Status</th>
              {BIP_LIST_IDS.map((id) => (
                <th key={id} scope="col" className="hide-phone">
                  In {BIP_LISTS[id].name}
                </th>
              ))}
              <th scope="col" className="hide-phone">
                On Blocklore
              </th>
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.n}>
                <td className="num">{r.n}</td>
                <td className="title">
                  <Link href={`/proposals/${r.n}`}>{r.title}</Link>
                </td>
                <td className="hide-phone muted">{r.layer ?? r.type}</td>
                <td>
                  <span className={`badge ${bipStatusTone(r.status)}`}>{r.status}</span>
                </td>
                {BIP_LIST_IDS.map((id) => {
                  const e = r.lists[id];
                  return (
                    <td key={id} className="hide-phone">
                      {e ? (
                        <Link href={`/proposals/${r.n}#${BIP_LISTS[id].anchor}`}>
                          {e.since ? `Since ${e.since}` : "Listed"}
                        </Link>
                      ) : (
                        <span className="muted">Not listed</span>
                      )}
                    </td>
                  );
                })}
                <td className="hide-phone">
                  {r.cites.length > 0 ? (
                    <details>
                      <summary>
                        {r.cites.length} claim{r.cites.length === 1 ? "" : "s"}
                      </summary>
                      <ul>
                        {r.cites.map((c) => (
                          <li key={c.id}>
                            <Link href={`/claims/${c.id}`}>{c.statement}</Link>
                          </li>
                        ))}
                      </ul>
                    </details>
                  ) : (
                    <span className="muted">None yet</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
    </>
  );
}

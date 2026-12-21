"use client";
import { useEffect, useState } from "react";
import { toast } from "@/lib/toast";

import { AdminEmpty, AdminList, AdminLoading, AdminRow, Pager } from "../ui";

interface Entry {
  adminId: string;
  action: string;
  targetId: string;
  time: string;
  details?: { username?: string; title?: string };
}

export default function AuditLog() {
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState<Entry[]>([]);
  const [total, setTotal] = useState(0);
  const [pageSize, setPageSize] = useState(25);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    const t = setTimeout(async () => {
      setLoading(true);
      try {
        const res = await fetch(`/api/admin/audit?page=${page}`);
        if (!res.ok) throw new Error((await res.json().catch(() => null))?.message || "Failed");
        const json = await res.json();
        if (cancelled) return;
        setRows(json.data);
        setTotal(json.total);
        setPageSize(json.pageSize);
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Failed to load audit log");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 0);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [page]);

  const pages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="space-y-4">
      {loading ? (
        <AdminLoading />
      ) : rows.length === 0 ? (
        <AdminEmpty>No admin actions yet.</AdminEmpty>
      ) : (
        <AdminList>
          {rows.map((r, i) => (
            <AdminRow key={i} className="justify-between">
              <span>
                <b className="font-semibold">{r.action}</b> · {r.details?.title ? `“${r.details.title}”` : `@${r.details?.username || r.targetId}`}
              </span>
              <span className="text-xs text-gray-500 dark:text-gray-400">
                admin {r.adminId.slice(-6)} · {new Date(r.time).toLocaleString()}
              </span>
            </AdminRow>
          ))}
        </AdminList>
      )}
      <Pager page={page} pages={pages} onPage={setPage} />
    </div>
  );
}

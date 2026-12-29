const STYLES: Record<string, string> = {
  SCHEDULED: "bg-slate-100 text-slate-700",
  ACTIVE: "bg-emerald-100 text-emerald-800",
  DELAYED: "bg-amber-100 text-amber-800",
  CANCELLED: "bg-rose-100 text-rose-800",
  CLOSED: "bg-slate-200 text-slate-700",
  BOOKED: "bg-sky-100 text-sky-800",
  CHECKED_IN: "bg-indigo-100 text-indigo-800",
  IN_CONSULTATION: "bg-emerald-100 text-emerald-800",
  COMPLETED: "bg-slate-100 text-slate-700",
  NO_SHOW: "bg-amber-100 text-amber-800",
};

export function StatusBadge({ status }: { status: string }) {
  const cls = STYLES[status] ?? "bg-slate-100 text-slate-700";
  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${cls}`}
    >
      {status.replace(/_/g, " ")}
    </span>
  );
}

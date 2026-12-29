import Link from "next/link";
import { StatusBadge } from "./StatusBadge";
import type { PublicQueueState } from "@/lib/types";

interface LiveQueuePanelProps {
  sessionId: string;
  queue: PublicQueueState | null;
  connected: boolean;
}

export function LiveQueuePanel({
  sessionId,
  queue,
  connected,
}: LiveQueuePanelProps) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-base font-semibold text-slate-900">Live Queue</h2>
        <span
          className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ${
            connected
              ? "bg-emerald-100 text-emerald-800"
              : "bg-amber-100 text-amber-800"
          }`}
        >
          <span
            className={`h-2 w-2 rounded-full ${
              connected ? "bg-emerald-500" : "bg-amber-500"
            }`}
          />
          {connected ? "Live" : "Reconnecting..."}
        </span>
      </div>

      <div className="mt-2 flex items-center justify-between text-xs text-slate-500">
        <span>Real-time updates</span>
        {queue && <StatusBadge status={queue.status} />}
      </div>

      {queue && queue.delayMinutes > 0 && (
        <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
          Delayed by ~<strong>{queue.delayMinutes} min</strong> (estimate).
        </div>
      )}

      <div className="mt-4 grid grid-cols-2 gap-3">
        <div className="rounded-lg bg-teal-50 p-3 text-center">
          <p className="text-[11px] font-semibold tracking-wide text-teal-800 uppercase">
            Now Serving
          </p>
          <p className="mt-1 text-2xl font-bold text-teal-900">
            {queue?.currentSerial != null ? `#${queue.currentSerial}` : "—"}
          </p>
        </div>

        <div className="rounded-lg bg-slate-100 p-3 text-center">
          <p className="text-[11px] font-semibold tracking-wide text-slate-600 uppercase">
            Waiting
          </p>
          <p className="mt-1 text-2xl font-bold text-slate-900">
            {queue ? queue.checkedInSerials.length : "—"}
          </p>
        </div>
      </div>

      <div className="mt-4">
        <p className="text-xs font-medium text-slate-600">
          Checked-in serials
        </p>
        {queue && queue.checkedInSerials.length > 0 ? (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {queue.checkedInSerials.map((serial) => (
              <span
                key={serial}
                className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-xs font-semibold text-slate-800"
              >
                #{serial}
              </span>
            ))}
          </div>
        ) : (
          <p className="mt-1 text-xs text-slate-500">Nobody waiting yet.</p>
        )}
      </div>

      <div className="mt-4 border-t border-slate-100 pt-3">
        <Link
          href={`/queue/${sessionId}`}
          className="text-xs font-medium text-teal-700 hover:underline"
        >
          Full screen display →
        </Link>
      </div>
    </section>
  );
}

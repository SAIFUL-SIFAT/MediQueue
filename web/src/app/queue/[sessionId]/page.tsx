"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { Navbar } from "@/components/Navbar";
import { StatusBadge } from "@/components/StatusBadge";
import { PUBLIC_API_URL, apiFetch } from "@/lib/api";
import type { AuthUser, PublicQueueState } from "@/lib/types";

function LiveQueueContent() {
  const params = useParams<{ sessionId: string }>();
  const sessionId = params.sessionId;
  const [user, setUser] = useState<AuthUser | null>(null);
  const [queue, setQueue] = useState<PublicQueueState | null>(null);
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    let active = true;
    void apiFetch<{ user: AuthUser }>("/auth/me")
      .then(({ user: me }) => {
        if (active) setUser(me);
      })
      .catch(() => {
        if (active) setUser(null);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!sessionId) return;

    const source = new EventSource(
      `${PUBLIC_API_URL}/sessions/${sessionId}/stream`,
    );

    source.onopen = () => {
      setConnected(true);
    };

    source.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data) as PublicQueueState;
        setQueue(data);
        setConnected(true);
      } catch {
        // ignore malformed event
      }
    };

    source.onerror = () => {
      setConnected(false);
    };

    return () => {
      source.close();
    };
  }, [sessionId]);

  const backHref =
    user?.role === "DOCTOR"
      ? "/doctor"
      : user?.role === "RECEPTIONIST"
        ? "/reception"
        : user?.role === "PATIENT"
          ? "/book"
          : "/";

  const backLabel =
    user?.role === "DOCTOR"
      ? "← Back to doctor console"
      : user?.role === "RECEPTIONIST"
        ? "← Back to reception"
        : user?.role === "PATIENT"
          ? "← Back to booking"
          : "← Back home";

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <Navbar user={user} />
      <main className="mx-auto max-w-2xl px-4 py-12">
        <div className="mb-4 flex items-center justify-between">
          <Link
            href={backHref}
            className="text-sm font-medium text-teal-700 hover:underline"
          >
            {backLabel}
          </Link>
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

        <div className="rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
          <div className="flex items-center justify-between">
            <h1 className="text-2xl font-bold tracking-tight">Live Queue</h1>
            {queue && <StatusBadge status={queue.status} />}
          </div>
          <p className="mt-1 text-xs text-slate-500">
            Updates arrive automatically. No personal names or IDs are shown.
          </p>

          {queue && queue.delayMinutes > 0 && (
            <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-800">
              Session delayed by approximately{" "}
              <strong>{queue.delayMinutes} minutes</strong> (estimate).
            </div>
          )}

          <div className="mt-8 grid gap-6 sm:grid-cols-2">
            <div className="rounded-xl bg-teal-50 p-6 text-center">
              <p className="text-xs font-semibold tracking-wide text-teal-800 uppercase">
                Now Serving
              </p>
              <p className="mt-2 text-5xl font-bold text-teal-900">
                {queue?.currentSerial != null ? `#${queue.currentSerial}` : "—"}
              </p>
            </div>

            <div className="rounded-xl bg-slate-100 p-6 text-center">
              <p className="text-xs font-semibold tracking-wide text-slate-600 uppercase">
                Checked-in Waiting
              </p>
              <p className="mt-2 text-5xl font-bold text-slate-900">
                {queue ? queue.checkedInSerials.length : "—"}
              </p>
            </div>
          </div>

          <div className="mt-8">
            <h2 className="text-sm font-semibold text-slate-700">
              Waiting Serials (in call order)
            </h2>
            {queue && queue.checkedInSerials.length > 0 ? (
              <div className="mt-3 flex flex-wrap gap-2">
                {queue.checkedInSerials.map((serial) => (
                  <span
                    key={serial}
                    className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-sm font-semibold text-slate-800"
                  >
                    #{serial}
                  </span>
                ))}
              </div>
            ) : (
              <p className="mt-2 text-sm text-slate-500">
                No checked-in patients waiting right now.
              </p>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}

export default function LiveQueuePage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-slate-50 text-slate-900">
          <Navbar user={null} />
          <p className="mx-auto max-w-2xl px-4 py-12 text-sm text-slate-500">
            Loading queue...
          </p>
        </div>
      }
    >
      <LiveQueueContent />
    </Suspense>
  );
}

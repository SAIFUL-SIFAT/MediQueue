"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { Navbar } from "@/components/Navbar";
import { StatusBadge } from "@/components/StatusBadge";
import {
  PUBLIC_API_URL,
  apiFetch,
  formatDisplayDate,
  formatTime,
} from "@/lib/api";
import type {
  AppointmentItem,
  AuthUser,
  PublicQueueState,
} from "@/lib/types";

interface PublicSessionInfo {
  id: string;
  doctorName: string;
  specialty: string;
  branchName: string;
  sessionDate: string;
  startTime: string;
  endTime: string;
  slotMinutes: number;
  status: string;
  delayMinutes: number;
}

function minutesUntilSlotDhaka(sessionDate: string, slotTime: string): number {
  const [y, m, d] = sessionDate.split("-").map(Number);
  const [hh, mm] = slotTime.split(":").map(Number);
  // Asia/Dhaka is UTC+06:00 with no DST
  const slotUtcMs = Date.UTC(y, m - 1, d, hh - 6, mm);
  return Math.max(0, Math.round((slotUtcMs - Date.now()) / 60_000));
}

function LiveQueueContent() {
  const params = useParams<{ sessionId: string }>();
  const sessionId = params.sessionId;
  const [user, setUser] = useState<AuthUser | null>(null);
  const [info, setInfo] = useState<PublicSessionInfo | null>(null);
  const [myAppt, setMyAppt] = useState<AppointmentItem | null>(null);
  const [queue, setQueue] = useState<PublicQueueState | null>(null);
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    if (!sessionId) return;
    let active = true;

    void apiFetch<PublicSessionInfo>(`/sessions/${sessionId}/info`)
      .then((data) => {
        if (active) setInfo(data);
      })
      .catch(() => undefined);

    void apiFetch<{ user: AuthUser }>("/auth/me")
      .then(async ({ user: me }) => {
        if (!active) return;
        setUser(me);
        if (me.role === "PATIENT") {
          const appts = await apiFetch<AppointmentItem[]>("/appointments/mine");
          if (!active) return;
          const match =
            appts.find(
              (a) =>
                a.sessionId === sessionId &&
                (a.status === "BOOKED" ||
                  a.status === "CHECKED_IN" ||
                  a.status === "IN_CONSULTATION"),
            ) ?? null;
          setMyAppt(match);
        }
      })
      .catch(() => {
        if (active) {
          setUser(null);
          setMyAppt(null);
        }
      });

    return () => {
      active = false;
    };
  }, [sessionId]);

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

  const patientsAhead =
    myAppt && queue
      ? queue.checkedInSerials.filter((s) => s < myAppt.serial).length +
        (queue.currentSerial !== null && queue.currentSerial !== myAppt.serial
          ? 1
          : 0)
      : null;

  const estimatedWaitMinutes =
    myAppt && info && queue && patientsAhead !== null
      ? Math.max(
          patientsAhead * info.slotMinutes,
          minutesUntilSlotDhaka(info.sessionDate, myAppt.slotTime) +
            queue.delayMinutes,
        )
      : null;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <Navbar user={user} />
      <main className="mx-auto max-w-2xl px-4 py-10">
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

        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h1 className="text-2xl font-bold tracking-tight">
                {info ? info.doctorName : "Live Queue"}
              </h1>
              {info ? (
                <p className="mt-0.5 text-sm text-slate-600">
                  {info.specialty} · {info.branchName} ·{" "}
                  {formatDisplayDate(info.sessionDate)} ·{" "}
                  {formatTime(info.startTime)}–{formatTime(info.endTime)}
                </p>
              ) : (
                <p className="mt-1 text-xs text-slate-500">
                  Updates arrive automatically. No personal names or IDs are
                  shown.
                </p>
              )}
            </div>
            {queue && <StatusBadge status={queue.status} />}
          </div>

          {queue && queue.delayMinutes > 0 && (
            <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-800">
              Session delayed by approximately{" "}
              <strong>{queue.delayMinutes} minutes</strong> (estimate).
            </div>
          )}

          {myAppt && (
            <div className="mt-5 rounded-xl border border-teal-200 bg-teal-50/70 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold tracking-wide text-teal-800 uppercase">
                  Your Booking
                </p>
                <StatusBadge status={myAppt.status} />
              </div>
              <div className="mt-2 grid grid-cols-3 gap-2 text-center">
                <div>
                  <p className="text-[11px] text-teal-700">Your serial</p>
                  <p className="text-xl font-bold text-teal-900">
                    #{myAppt.serial}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-teal-700">Ahead</p>
                  <p className="text-xl font-bold text-teal-900">
                    {patientsAhead ?? "—"}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-teal-700">Est. wait</p>
                  <p className="text-xl font-bold text-teal-900">
                    {estimatedWaitMinutes !== null
                      ? `~${estimatedWaitMinutes}m`
                      : "—"}
                  </p>
                </div>
              </div>
              <p className="mt-1.5 text-[11px] text-teal-800">
                Wait time is an estimate based on slot length and reported
                delay.
              </p>
            </div>
          )}

          <div className="mt-6 grid gap-4 sm:grid-cols-2">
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

          <div className="mt-6">
            <h2 className="text-sm font-semibold text-slate-700">
              Waiting Serials (in call order)
            </h2>
            {queue && queue.checkedInSerials.length > 0 ? (
              <div className="mt-3 flex flex-wrap gap-2">
                {queue.checkedInSerials.map((serial) => (
                  <span
                    key={serial}
                    className={`rounded-lg border px-3 py-1.5 text-sm font-semibold ${
                      myAppt?.serial === serial
                        ? "border-teal-500 bg-teal-100 text-teal-900"
                        : "border-slate-200 bg-slate-50 text-slate-800"
                    }`}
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

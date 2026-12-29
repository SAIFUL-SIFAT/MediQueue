"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { LiveQueuePanel } from "@/components/LiveQueuePanel";
import { Navbar } from "@/components/Navbar";
import { StatusBadge } from "@/components/StatusBadge";
import { ApiError, apiFetch, formatDisplayDate, formatTime } from "@/lib/api";
import type {
  AuthUser,
  SessionSummary,
  StaffAppointmentItem,
} from "@/lib/types";
import { useSessionStream } from "@/lib/useSessionStreams";

export default function DoctorPage() {
  const router = useRouter();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(
    null,
  );
  const [appointments, setAppointments] = useState<StaffAppointmentItem[]>([]);
  const [delayMinutes, setDelayMinutes] = useState("15");
  const [reason, setReason] = useState("");
  const [pendingConfirm, setPendingConfirm] = useState<
    "delay" | "cancel" | null
  >(null);
  const [message, setMessage] = useState<{
    type: "ok" | "error";
    text: string;
  } | null>(null);
  const [loading, setLoading] = useState(true);

  const selectedSession =
    sessions.find((s) => s.id === selectedSessionId) ?? null;

  const currentAppointment =
    appointments.find((a) => a.status === "IN_CONSULTATION") ?? null;
  const checkedIn = appointments.filter((a) => a.status === "CHECKED_IN");
  const nextPatient = checkedIn[0] ?? null;

  const loadOwnSessions = useCallback(async (doctorName: string) => {
    const all = await apiFetch<SessionSummary[]>("/sessions");
    const own = all.filter((s) => s.doctor.name === doctorName);
    setSessions(own);
    return own;
  }, []);

  const loadAppointments = useCallback(async (sessionId: string) => {
    const list = await apiFetch<StaffAppointmentItem[]>(
      `/sessions/${sessionId}/appointments`,
    );
    setAppointments(list);
  }, []);

  const handleStreamUpdate = useCallback(
    (sessionId: string) => {
      const handleAuthError = (err: unknown) => {
        if (
          err instanceof ApiError &&
          (err.status === 401 || err.status === 403)
        ) {
          setMessage({
            type: "error",
            text: "Your session changed in another tab. Please sign in again.",
          });
        }
      };
      if (user) {
        void loadOwnSessions(user.name).catch(handleAuthError);
      }
      if (selectedSessionId === sessionId) {
        void loadAppointments(sessionId).catch(handleAuthError);
      }
    },
    [loadAppointments, loadOwnSessions, selectedSessionId, user],
  );

  const { queueState, connected } = useSessionStream(
    selectedSessionId,
    handleStreamUpdate,
  );

  useEffect(() => {
    let active = true;
    async function init() {
      try {
        const { user: me } = await apiFetch<{ user: AuthUser }>("/auth/me");
        if (!active) return;
        if (me.role !== "DOCTOR") {
          router.replace(me.role === "RECEPTIONIST" ? "/reception" : "/book");
          return;
        }
        setUser(me);
        const own = await loadOwnSessions(me.name);
        if (own.length > 0 && active) {
          setSelectedSessionId(own[0].id);
          await loadAppointments(own[0].id);
        }
      } catch {
        router.replace("/login");
      } finally {
        if (active) setLoading(false);
      }
    }
    void init();
    return () => {
      active = false;
    };
  }, [loadAppointments, loadOwnSessions, router]);

  async function refresh() {
    if (!user) return;
    await loadOwnSessions(user.name);
    if (selectedSessionId) {
      await loadAppointments(selectedSessionId);
    }
  }

  async function handleCallNext() {
    if (!selectedSession || !nextPatient) return;
    setMessage(null);
    try {
      const res = await apiFetch<{
        currentAppointment: { serial: number } | null;
      }>(`/sessions/${selectedSession.id}/call-next`, {
        method: "POST",
        body: JSON.stringify(
          currentAppointment
            ? { currentAppointmentId: currentAppointment.id }
            : {},
        ),
      });
      setMessage({
        type: "ok",
        text: res.currentAppointment
          ? `Called serial #${res.currentAppointment.serial}.`
          : "No checked-in patients waiting.",
      });
      await refresh();
    } catch (err) {
      setMessage({
        type: "error",
        text: err instanceof ApiError ? err.message : "Call next failed",
      });
      await refresh();
    }
  }

  async function handleComplete() {
    if (!selectedSession) return;
    setMessage(null);
    try {
      await apiFetch(`/sessions/${selectedSession.id}/complete`, {
        method: "POST",
      });
      setMessage({ type: "ok", text: "Visit completed." });
      await refresh();
    } catch (err) {
      setMessage({
        type: "error",
        text: err instanceof ApiError ? err.message : "Complete failed",
      });
      await refresh();
    }
  }

  async function executeScheduleAction(kind: "delay" | "cancel") {
    if (!selectedSession || !reason.trim()) return;
    setMessage(null);
    try {
      await apiFetch(`/sessions/${selectedSession.id}/${kind}`, {
        method: "PATCH",
        body: JSON.stringify(
          kind === "delay"
            ? {
                delayMinutes: Number(delayMinutes),
                reason: reason.trim(),
                version: selectedSession.version,
              }
            : {
                reason: reason.trim(),
                version: selectedSession.version,
              },
        ),
      });
      setReason("");
      setPendingConfirm(null);
      setMessage({
        type: "ok",
        text:
          kind === "delay"
            ? "Session delayed and patients notified."
            : "Session cancelled and patients notified.",
      });
      await refresh();
    } catch (err) {
      setPendingConfirm(null);
      setMessage({
        type: "error",
        text: err instanceof ApiError ? err.message : "Action failed",
      });
      await refresh();
    }
  }

  function requestScheduleConfirm(kind: "delay" | "cancel") {
    if (!reason.trim()) {
      setMessage({
        type: "error",
        text: "Please enter a reason before continuing.",
      });
      return;
    }
    setMessage(null);
    setPendingConfirm(kind);
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50">
        <Navbar user={user} />
        <p className="mx-auto max-w-7xl px-6 py-12 text-sm text-slate-600">
          Loading...
        </p>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <Navbar user={user} />
      <main className="mx-auto max-w-7xl space-y-4 px-4 py-4 sm:px-6">
        {message && (
          <div
            className={`rounded-lg border px-4 py-2 text-sm ${
              message.type === "ok"
                ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                : "border-rose-200 bg-rose-50 text-rose-700"
            }`}
          >
            {message.text}
          </div>
        )}

        {/* Wrapping session grid — all upcoming days visible at a glance */}
        <section className="rounded-xl border border-slate-200 bg-white p-3">
          <div className="mb-2 flex items-center justify-between">
            <p className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
              Your Sessions
            </p>
            <p className="text-xs text-slate-500">
              {sessions.reduce((sum, s) => sum + s.activeBookingCount, 0)} total
              booked
            </p>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 md:grid-cols-4 lg:grid-cols-7">
            {sessions.length === 0 && (
              <p className="text-sm text-slate-500">No upcoming sessions.</p>
            )}
            {sessions.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => {
                  setSelectedSessionId(s.id);
                  setPendingConfirm(null);
                  void loadAppointments(s.id);
                }}
                className={`w-full rounded-lg border px-2.5 py-2 text-left text-xs transition ${
                  s.id === selectedSessionId
                    ? "border-teal-600 bg-teal-50 text-teal-900"
                    : s.activeBookingCount > 0
                      ? "border-teal-200 bg-white text-slate-800 hover:border-teal-400"
                      : "border-slate-200 bg-white text-slate-600 hover:border-slate-300"
                }`}
              >
                <div className="truncate font-semibold">
                  {formatDisplayDate(s.sessionDate)}
                </div>
                <div className="truncate text-[11px] text-slate-500">
                  {formatTime(s.startTime)}–{formatTime(s.endTime)} ·{" "}
                  {s.branch.name}
                </div>
                <div className="mt-1.5 flex flex-wrap items-center gap-1">
                  <span
                    className={`inline-flex items-center rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
                      s.activeBookingCount > 0
                        ? "bg-teal-100 text-teal-800"
                        : "bg-slate-100 text-slate-500"
                    }`}
                  >
                    {s.activeBookingCount} booked
                  </span>
                  {s.status !== "SCHEDULED" && (
                    <StatusBadge status={s.status} />
                  )}
                </div>
              </button>
            ))}
          </div>
        </section>

        {selectedSession && (
          <div className="grid gap-4 lg:grid-cols-12">
            {/* Left: Current Patient + Waiting queue */}
            <div className="space-y-4 lg:col-span-8">
              <section className="rounded-xl border border-teal-200 bg-white p-5 shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-semibold tracking-wide text-teal-700 uppercase">
                    Current Patient
                  </p>
                  {currentAppointment ? (
                    <StatusBadge status={currentAppointment.status} />
                  ) : (
                    <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-500">
                      NONE
                    </span>
                  )}
                </div>

                {currentAppointment ? (
                  <div className="mt-2">
                    <p className="text-3xl font-bold text-teal-900">
                      Serial #{currentAppointment.serial}
                    </p>
                    <p className="text-sm text-slate-600">
                      {currentAppointment.patient.name} ·{" "}
                      {formatTime(currentAppointment.slotTime)}
                    </p>
                  </div>
                ) : (
                  <div className="mt-2">
                    <p className="text-3xl font-bold text-slate-300">
                      Serial —
                    </p>
                    <p className="text-sm text-slate-500">
                      No patient currently in consultation.
                    </p>
                  </div>
                )}

                <div className="mt-4 flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    disabled={!nextPatient}
                    onClick={() => void handleCallNext()}
                    className="rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-700 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    Call next
                  </button>
                  <span className="text-xs text-slate-600">
                    {nextPatient ? (
                      <>
                        Next:{" "}
                        <strong>
                          #{nextPatient.serial} — {nextPatient.patient.name}
                        </strong>
                      </>
                    ) : (
                      "Disabled: nobody is checked in yet."
                    )}
                  </span>
                  <button
                    type="button"
                    disabled={!currentAppointment}
                    onClick={() => void handleComplete()}
                    className="ml-auto rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                  >
                    Complete visit
                  </button>
                </div>
              </section>

              <section className="flex max-h-[340px] flex-col rounded-xl border border-slate-200 bg-white p-4">
                <h2 className="text-sm font-semibold">
                  Waiting queue ({checkedIn.length})
                </h2>
                <div className="mt-2.5 flex-1 space-y-2 overflow-y-auto pr-1">
                  {checkedIn.length === 0 && (
                    <p className="py-4 text-sm text-slate-500">
                      No checked-in patients waiting.
                    </p>
                  )}
                  {checkedIn.map((appt) => (
                    <div
                      key={appt.id}
                      className="flex items-center justify-between rounded-lg border border-slate-200 px-3.5 py-2.5 text-sm"
                    >
                      <span>
                        <strong>#{appt.serial}</strong> ·{" "}
                        {formatTime(appt.slotTime)} — {appt.patient.name}
                      </span>
                      <StatusBadge status={appt.status} />
                    </div>
                  ))}
                </div>
              </section>
            </div>

            {/* Right: Live Queue + Session schedule */}
            <div className="space-y-4 lg:col-span-4">
              <LiveQueuePanel
                sessionId={selectedSession.id}
                queue={queueState}
                connected={connected}
              />

              <section className="rounded-xl border border-slate-200 bg-white p-4">
                <h2 className="text-sm font-semibold">Session schedule</h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  {selectedSession.delayMinutes > 0
                    ? `Currently delayed by ${selectedSession.delayMinutes} min.`
                    : "Running on time."}
                </p>
                <div className="mt-2.5 space-y-2.5">
                  <input
                    type="number"
                    min={1}
                    max={240}
                    value={delayMinutes}
                    onChange={(e) => setDelayMinutes(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                  />
                  <input
                    type="text"
                    value={reason}
                    onChange={(e) => {
                      setReason(e.target.value);
                      setPendingConfirm(null);
                    }}
                    placeholder="Reason (required)"
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                  />

                  {pendingConfirm ? (
                    <div className="rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-900">
                      <p>
                        {pendingConfirm === "delay"
                          ? `Delay session by ${delayMinutes} min and notify all booked patients?`
                          : "Cancel this session and notify all booked patients?"}
                      </p>
                      <div className="mt-2 flex gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            void executeScheduleAction(pendingConfirm)
                          }
                          className={`flex-1 rounded-md px-2.5 py-1.5 font-semibold text-white ${
                            pendingConfirm === "delay"
                              ? "bg-amber-600 hover:bg-amber-700"
                              : "bg-rose-600 hover:bg-rose-700"
                          }`}
                        >
                          Confirm
                        </button>
                        <button
                          type="button"
                          onClick={() => setPendingConfirm(null)}
                          className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-medium text-slate-700"
                        >
                          Keep
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => requestScheduleConfirm("delay")}
                        className="flex-1 rounded-lg bg-amber-500 px-3 py-2 text-xs font-semibold text-white hover:bg-amber-600"
                      >
                        Delay
                      </button>
                      <button
                        type="button"
                        onClick={() => requestScheduleConfirm("cancel")}
                        className="flex-1 rounded-lg bg-rose-600 px-3 py-2 text-xs font-semibold text-white hover:bg-rose-700"
                      >
                        Cancel session
                      </button>
                    </div>
                  )}
                </div>
              </section>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}

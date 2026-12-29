"use client";

import { useRouter } from "next/navigation";
import { FormEvent, useCallback, useEffect, useState } from "react";
import { LiveQueuePanel } from "@/components/LiveQueuePanel";
import { Navbar } from "@/components/Navbar";
import { StatusBadge } from "@/components/StatusBadge";
import { ApiError, apiFetch, formatDisplayDate, formatTime } from "@/lib/api";
import type {
  AuthUser,
  SessionSummary,
  SlotAvailability,
  StaffAppointmentItem,
} from "@/lib/types";
import { useSessionStream } from "@/lib/useSessionStreams";

export default function ReceptionPage() {
  const router = useRouter();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(
    null,
  );
  const [appointments, setAppointments] = useState<StaffAppointmentItem[]>([]);
  const [freeSlots, setFreeSlots] = useState<SlotAvailability[]>([]);
  const [patientPhone, setPatientPhone] = useState("");
  const [lookedUpPatient, setLookedUpPatient] = useState<{
    id: string;
    name: string;
    phone: string;
  } | null>(null);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [slotTime, setSlotTime] = useState("");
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

  const loadSessions = useCallback(async (branchId: string | null) => {
    const query = branchId ? `?branchId=${branchId}` : "";
    const list = await apiFetch<SessionSummary[]>(`/sessions${query}`);
    setSessions(list);
    return list;
  }, []);

  const loadSessionDetails = useCallback(async (sessionId: string) => {
    const [appts, slotRes] = await Promise.all([
      apiFetch<StaffAppointmentItem[]>(`/sessions/${sessionId}/appointments`),
      apiFetch<{ slots: SlotAvailability[] }>(`/sessions/${sessionId}/slots`),
    ]);
    setAppointments(appts);
    const available = slotRes.slots.filter((s) => s.available);
    setFreeSlots(available);
    setSlotTime((prev) =>
      available.some((s) => s.slotTime === prev)
        ? prev
        : (available[0]?.slotTime ?? ""),
    );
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
        void loadSessions(user.branchId).catch(handleAuthError);
      }
      if (selectedSessionId === sessionId) {
        void loadSessionDetails(sessionId).catch(handleAuthError);
      }
    },
    [loadSessionDetails, loadSessions, selectedSessionId, user],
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
        if (me.role !== "RECEPTIONIST") {
          router.replace(me.role === "DOCTOR" ? "/doctor" : "/book");
          return;
        }
        setUser(me);
        const list = await loadSessions(me.branchId);
        if (list.length > 0 && active) {
          setSelectedSessionId(list[0].id);
          await loadSessionDetails(list[0].id);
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
  }, [loadSessionDetails, loadSessions, router]);

  async function refreshCurrent() {
    if (!user) return;
    await loadSessions(user.branchId);
    if (selectedSessionId) {
      await loadSessionDetails(selectedSessionId);
    }
  }

  async function handleAction(path: string, okText: string) {
    setMessage(null);
    try {
      await apiFetch(path, { method: "PATCH" });
      setMessage({ type: "ok", text: okText });
      await refreshCurrent();
    } catch (err) {
      setMessage({
        type: "error",
        text: err instanceof ApiError ? err.message : "Action failed",
      });
    }
  }

  async function handleLookupPatient() {
    setLookupError(null);
    setLookedUpPatient(null);
    const trimmed = patientPhone.trim();
    if (!trimmed) {
      setLookupError("Enter a phone number first.");
      return;
    }
    try {
      const found = await apiFetch<{ id: string; name: string; phone: string }>(
        `/appointments/patient-by-phone?phone=${encodeURIComponent(trimmed)}`,
      );
      setLookedUpPatient(found);
    } catch (err) {
      setLookupError(
        err instanceof ApiError ? err.message : "Patient not found",
      );
    }
  }

  async function handleBookForPatient(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedSession || !lookedUpPatient || !slotTime) return;
    setMessage(null);
    try {
      await apiFetch("/appointments", {
        method: "POST",
        headers: { "Idempotency-Key": crypto.randomUUID() },
        body: JSON.stringify({
          sessionId: selectedSession.id,
          slotTime,
          patientPhone: lookedUpPatient.phone,
        }),
      });
      setPatientPhone("");
      setLookedUpPatient(null);
      setMessage({
        type: "ok",
        text: `Booked slot for ${lookedUpPatient.name}.`,
      });
      await refreshCurrent();
    } catch (err) {
      setMessage({
        type: "error",
        text: err instanceof ApiError ? err.message : "Booking failed",
      });
      await refreshCurrent();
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
      await refreshCurrent();
    } catch (err) {
      setPendingConfirm(null);
      setMessage({
        type: "error",
        text: err instanceof ApiError ? err.message : "Action failed",
      });
      await refreshCurrent();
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
              Branch Sessions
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
                  void loadSessionDetails(s.id);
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
                  {s.doctor.name} · {formatTime(s.startTime)}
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
            {/* Left: Appointments list */}
            <section className="flex max-h-[580px] flex-col rounded-xl border border-slate-200 bg-white p-4 lg:col-span-8">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h1 className="text-base font-semibold">
                    {selectedSession.doctor.name} ·{" "}
                    {formatDisplayDate(selectedSession.sessionDate)}
                  </h1>
                  <p className="text-xs text-slate-500">
                    {formatTime(selectedSession.startTime)}–
                    {formatTime(selectedSession.endTime)} ·{" "}
                    {selectedSession.branch.name}
                  </p>
                </div>
                <StatusBadge status={selectedSession.status} />
              </div>

              <div className="mt-3 flex-1 space-y-2 overflow-y-auto pr-1">
                {appointments.length === 0 && (
                  <p className="py-6 text-center text-sm text-slate-500">
                    No appointments booked for this session yet.
                  </p>
                )}
                {appointments.map((appt) => (
                  <div
                    key={appt.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 p-3"
                  >
                    <div>
                      <p className="text-sm font-semibold">
                        #{appt.serial} · {formatTime(appt.slotTime)} —{" "}
                        {appt.patient.name}
                      </p>
                      <p className="text-xs text-slate-500">
                        {appt.patient.phone}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <StatusBadge status={appt.status} />
                      {appt.status === "BOOKED" && (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              void handleAction(
                                `/appointments/${appt.id}/check-in`,
                                `Checked in serial #${appt.serial}.`,
                              )
                            }
                            className="rounded-md bg-teal-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-700"
                          >
                            Check in
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void handleAction(
                                `/appointments/${appt.id}/no-show`,
                                `Marked serial #${appt.serial} no-show.`,
                              )
                            }
                            className="rounded-md border border-slate-200 px-2 py-1 text-xs text-slate-600 hover:bg-slate-50"
                          >
                            No-show
                          </button>
                        </>
                      )}
                      {appt.status === "CHECKED_IN" && (
                        <button
                          type="button"
                          onClick={() =>
                            void handleAction(
                              `/appointments/${appt.id}/cancel`,
                              `Cancelled serial #${appt.serial}.`,
                            )
                          }
                          className="rounded-md px-2.5 py-1 text-xs font-medium text-rose-600 hover:bg-rose-50"
                        >
                          Cancel
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </section>

            {/* Right: Live Queue + Phone booking + Schedule */}
            <div className="space-y-4 lg:col-span-4">
              <LiveQueuePanel
                sessionId={selectedSession.id}
                queue={queueState}
                connected={connected}
              />

              <section className="rounded-xl border border-slate-200 bg-white p-4">
                <h2 className="text-sm font-semibold">
                  Book for patient by phone
                </h2>
                <form
                  onSubmit={handleBookForPatient}
                  className="mt-2.5 space-y-2.5"
                >
                  <div className="flex gap-2">
                    <input
                      type="text"
                      required
                      placeholder="+8801700000001"
                      value={patientPhone}
                      onChange={(e) => {
                        setPatientPhone(e.target.value);
                        setLookedUpPatient(null);
                        setLookupError(null);
                      }}
                      className="min-w-0 flex-1 rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                    />
                    <button
                      type="button"
                      onClick={() => void handleLookupPatient()}
                      className="shrink-0 rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
                    >
                      Find
                    </button>
                  </div>

                  {lookupError && (
                    <p className="text-xs text-rose-600">{lookupError}</p>
                  )}

                  {lookedUpPatient && (
                    <p className="rounded-md bg-teal-50 px-2.5 py-1.5 text-xs text-teal-900">
                      Patient: <strong>{lookedUpPatient.name}</strong>
                    </p>
                  )}

                  <select
                    value={slotTime}
                    onChange={(e) => setSlotTime(e.target.value)}
                    disabled={freeSlots.length === 0}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm disabled:bg-slate-100"
                  >
                    {freeSlots.length === 0 ? (
                      <option value="">No free slots</option>
                    ) : (
                      freeSlots.map((slot) => (
                        <option key={slot.slotTime} value={slot.slotTime}>
                          #{slot.serial} · {formatTime(slot.slotTime)} (Free)
                        </option>
                      ))
                    )}
                  </select>

                  <button
                    type="submit"
                    disabled={!lookedUpPatient || !slotTime}
                    className="w-full rounded-lg bg-teal-600 px-3 py-2 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
                  >
                    Book free slot
                  </button>
                </form>
              </section>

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
                    placeholder="Delay minutes"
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

"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { LiveQueuePanel } from "@/components/LiveQueuePanel";
import { Navbar } from "@/components/Navbar";
import { StatusBadge } from "@/components/StatusBadge";
import { ApiError, apiFetch, formatDisplayDate, formatTime } from "@/lib/api";
import type {
  AppointmentItem,
  AuthUser,
  NotificationItem,
  SessionSummary,
  SlotAvailability,
} from "@/lib/types";
import { useSessionStream } from "@/lib/useSessionStreams";

const PROGRESS_STEPS = [
  { key: "BOOKED", label: "Booked" },
  { key: "CHECKED_IN", label: "Checked in" },
  { key: "IN_CONSULTATION", label: "With doctor" },
  { key: "COMPLETED", label: "Done" },
] as const;

function stepIndexForStatus(status: AppointmentItem["status"]): number {
  const idx = PROGRESS_STEPS.findIndex((s) => s.key === status);
  return idx === -1 ? 0 : idx;
}

function nextActionCopy(status: AppointmentItem["status"]): string {
  switch (status) {
    case "BOOKED":
      return "Arrive at the clinic and check in at reception to join the live queue.";
    case "CHECKED_IN":
      return "You are checked in. Wait for your serial number to be called.";
    case "IN_CONSULTATION":
      return "It is your turn — please proceed to the doctor's room.";
    case "COMPLETED":
      return "Your consultation is complete.";
    default:
      return "";
  }
}

export default function BookPage() {
  const router = useRouter();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [selectedSession, setSelectedSession] = useState<SessionSummary | null>(
    null,
  );
  const [slots, setSlots] = useState<SlotAvailability[]>([]);
  const [selectedSlot, setSelectedSlot] = useState<SlotAvailability | null>(
    null,
  );
  const [appointments, setAppointments] = useState<AppointmentItem[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [message, setMessage] = useState<{
    type: "ok" | "error";
    text: string;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [confirming, setConfirming] = useState(false);

  const loadDashboard = useCallback(async () => {
    const [sessList, myAppts, myNotes] = await Promise.all([
      apiFetch<SessionSummary[]>("/sessions"),
      apiFetch<AppointmentItem[]>("/appointments/mine"),
      apiFetch<NotificationItem[]>("/notifications"),
    ]);
    setSessions(sessList);
    setAppointments(myAppts);
    setNotifications(myNotes);
  }, []);

  const loadSlots = useCallback(async (sessionId: string) => {
    const res = await apiFetch<{ slots: SlotAvailability[] }>(
      `/sessions/${sessionId}/slots`,
    );
    setSlots(res.slots);
  }, []);

  const activeAppointment =
    appointments.find(
      (a) =>
        a.status === "BOOKED" ||
        a.status === "CHECKED_IN" ||
        a.status === "IN_CONSULTATION",
    ) ?? null;

  const myBookingInSelectedSession = selectedSession
    ? (appointments.find(
        (a) =>
          a.sessionId === selectedSession.id &&
          a.status !== "CANCELLED",
      ) ?? null)
    : null;

  const watchedSessionId =
    selectedSession?.id ?? activeAppointment?.sessionId ?? null;

  const handleStreamUpdate = useCallback(
    (sessionId: string) => {
      void loadDashboard().catch((err: unknown) => {
        if (
          err instanceof ApiError &&
          (err.status === 401 || err.status === 403)
        ) {
          setMessage({
            type: "error",
            text: "Your session changed in another tab. Please sign in again.",
          });
        }
      });
      if (selectedSession?.id === sessionId) {
        void loadSlots(sessionId).catch(() => undefined);
      }
    },
    [loadDashboard, loadSlots, selectedSession?.id],
  );

  const { queueState, connected } = useSessionStream(
    watchedSessionId,
    handleStreamUpdate,
  );

  useEffect(() => {
    let active = true;
    async function init() {
      try {
        const { user: me } = await apiFetch<{ user: AuthUser }>("/auth/me");
        if (!active) return;
        if (me.role !== "PATIENT") {
          router.replace(me.role === "DOCTOR" ? "/doctor" : "/reception");
          return;
        }
        setUser(me);
        await loadDashboard();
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
  }, [loadDashboard, router]);

  async function handleSelectSession(session: SessionSummary) {
    setSelectedSession(session);
    setSelectedSlot(null);
    setMessage(null);
    await loadSlots(session.id);
  }

  async function handleConfirmBooking() {
    if (!selectedSession || !selectedSlot) return;
    setConfirming(true);
    setMessage(null);
    try {
      const idempotencyKey = crypto.randomUUID();
      await apiFetch("/appointments", {
        method: "POST",
        headers: { "Idempotency-Key": idempotencyKey },
        body: JSON.stringify({
          sessionId: selectedSession.id,
          slotTime: selectedSlot.slotTime,
        }),
      });
      setMessage({
        type: "ok",
        text: `Confirmed serial #${selectedSlot.serial} (${formatTime(selectedSlot.slotTime)}).`,
      });
      setSelectedSlot(null);
      await Promise.all([loadDashboard(), loadSlots(selectedSession.id)]);
    } catch (err) {
      setMessage({
        type: "error",
        text: err instanceof ApiError ? err.message : "Booking failed",
      });
      setSelectedSlot(null);
      await loadSlots(selectedSession.id);
    } finally {
      setConfirming(false);
    }
  }

  async function handleCancel(appointmentId: string) {
    setMessage(null);
    try {
      await apiFetch(`/appointments/${appointmentId}/cancel`, {
        method: "PATCH",
      });
      setMessage({ type: "ok", text: "Appointment cancelled." });
      await loadDashboard();
      if (selectedSession) {
        await loadSlots(selectedSession.id);
      }
    } catch (err) {
      setMessage({
        type: "error",
        text: err instanceof ApiError ? err.message : "Could not cancel",
      });
    }
  }

  const patientsAhead =
    activeAppointment &&
    queueState &&
    queueState.sessionId === activeAppointment.sessionId
      ? queueState.checkedInSerials.filter((s) => s < activeAppointment.serial)
          .length +
        (queueState.currentSerial !== null &&
        queueState.currentSerial !== activeAppointment.serial
          ? 1
          : 0)
      : null;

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

        <section className="rounded-xl border border-teal-200 bg-white p-4 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-xs font-semibold tracking-wide text-teal-700 uppercase">
                Active Booking
              </p>
              {activeAppointment ? (
                <>
                  <p className="text-lg font-bold text-slate-900">
                    Serial #{activeAppointment.serial} ·{" "}
                    {formatTime(activeAppointment.slotTime)} —{" "}
                    {activeAppointment.session.doctor.user.name}
                  </p>
                  <p className="text-xs text-slate-600">
                    {activeAppointment.session.branch.name} ·{" "}
                    {formatDisplayDate(activeAppointment.session.sessionDate)}
                    {patientsAhead !== null
                      ? ` · ${patientsAhead} patient${patientsAhead === 1 ? "" : "s"} ahead`
                      : ""}
                  </p>
                </>
              ) : (
                <>
                  <p className="text-lg font-bold text-slate-400">
                    Serial — · — — —
                  </p>
                  <p className="text-xs text-slate-500">
                    No active booking right now.
                  </p>
                </>
              )}
            </div>
            {activeAppointment ? (
              <StatusBadge status={activeAppointment.status} />
            ) : (
              <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-500">
                NONE
              </span>
            )}
          </div>

          <div className="mt-3 grid grid-cols-4 gap-1.5">
            {PROGRESS_STEPS.map((step, idx) => {
              const currentIdx = activeAppointment
                ? stepIndexForStatus(activeAppointment.status)
                : -1;
              const done = idx <= currentIdx;
              return (
                <div key={step.key} className="text-center">
                  <div
                    className={`h-1.5 rounded-full ${
                      done ? "bg-teal-600" : "bg-slate-200"
                    }`}
                  />
                  <p
                    className={`mt-1 text-[11px] font-medium ${
                      done ? "text-teal-800" : "text-slate-400"
                    }`}
                  >
                    {step.label}
                  </p>
                </div>
              );
            })}
          </div>
          <p className="mt-2 text-xs text-slate-600">
            {activeAppointment
              ? nextActionCopy(activeAppointment.status)
              : "Choose a doctor and time slot below to book an appointment."}
          </p>
        </section>

        <div className="grid gap-4 lg:grid-cols-12">
          {/* Left + Center: 3-step booking */}
          <div className="grid gap-4 lg:col-span-8 lg:grid-cols-2">
            {/* Step 1: Choose doctor */}
            <section className="flex max-h-[520px] flex-col rounded-xl border border-slate-200 bg-white p-4">
              <h2 className="text-sm font-semibold text-slate-900">
                1. Choose doctor
              </h2>
              <div className="mt-3 flex-1 space-y-2.5 overflow-y-auto pr-1">
                {sessions.length === 0 && (
                  <p className="text-sm text-slate-500">
                    No upcoming sessions scheduled.
                  </p>
                )}
                {sessions.map((session) => {
                  const isSelected = selectedSession?.id === session.id;
                  return (
                    <button
                      key={session.id}
                      type="button"
                      onClick={() => void handleSelectSession(session)}
                      className={`w-full rounded-lg border p-3 text-left transition ${
                        isSelected
                          ? "border-teal-600 bg-teal-50/60"
                          : "border-slate-200 hover:border-slate-300"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="text-sm font-semibold text-slate-900">
                            {session.doctor.name}
                          </p>
                          <p className="text-xs text-slate-600">
                            {session.doctor.specialty} · {session.branch.name}
                          </p>
                        </div>
                        <StatusBadge status={session.status} />
                      </div>
                      <p className="mt-1.5 text-xs text-slate-600">
                        {formatDisplayDate(session.sessionDate)} ·{" "}
                        {formatTime(session.startTime)}–
                        {formatTime(session.endTime)} ({session.slotMinutes}m)
                        {session.delayMinutes > 0
                          ? ` · Delayed ${session.delayMinutes}m`
                          : ""}
                      </p>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Step 2 & 3: Choose time + Confirm */}
            <section className="flex max-h-[520px] flex-col rounded-xl border border-slate-200 bg-white p-4">
              <h2 className="text-sm font-semibold text-slate-900">
                2. Choose time
              </h2>
              {selectedSession ? (
                <>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {selectedSession.doctor.name} ·{" "}
                    {formatDisplayDate(selectedSession.sessionDate)}
                  </p>

                  {myBookingInSelectedSession && (
                    <div className="mt-2 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-xs text-sky-800">
                      You already hold{" "}
                      <strong>#{myBookingInSelectedSession.serial}</strong> in
                      this session. One active booking per session is allowed.
                    </div>
                  )}

                  <div className="mt-3 grid flex-1 grid-cols-3 gap-2 overflow-y-auto pr-1 sm:grid-cols-3">
                    {slots.map((slot) => {
                      const isMine =
                        myBookingInSelectedSession?.slotTime === slot.slotTime;
                      const isPicked =
                        selectedSlot?.slotTime === slot.slotTime;
                      const disabled =
                        !slot.available ||
                        Boolean(myBookingInSelectedSession) ||
                        confirming;

                      let badge = "Free";
                      let cls =
                        "border-teal-200 bg-teal-50 text-teal-900 hover:bg-teal-100";

                      if (isMine) {
                        badge = "Yours";
                        cls =
                          "cursor-default border-sky-300 bg-sky-100 text-sky-900";
                      } else if (!slot.available) {
                        badge = "Taken";
                        cls =
                          "cursor-not-allowed border-slate-200 bg-slate-100 text-slate-400";
                      } else if (myBookingInSelectedSession) {
                        badge = "Locked";
                        cls =
                          "cursor-not-allowed border-slate-200 bg-slate-50 text-slate-400";
                      } else if (isPicked) {
                        badge = "Selected";
                        cls =
                          "border-teal-600 bg-teal-600 text-white shadow-sm";
                      }

                      return (
                        <button
                          key={slot.slotTime}
                          type="button"
                          disabled={disabled}
                          onClick={() => setSelectedSlot(slot)}
                          className={`rounded-lg border px-2 py-2 text-center text-xs transition ${cls}`}
                        >
                          <div className="font-semibold">
                            {formatTime(slot.slotTime)}
                          </div>
                          <div className="text-[11px]">
                            #{slot.serial} · {badge}
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  <div className="mt-3 border-t border-slate-200 pt-3">
                    <h3 className="text-xs font-semibold text-slate-700">
                      3. Confirm
                    </h3>
                    {selectedSlot ? (
                      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                        <p className="text-xs text-slate-700">
                          Serial <strong>#{selectedSlot.serial}</strong> at{" "}
                          <strong>{formatTime(selectedSlot.slotTime)}</strong>
                        </p>
                        <button
                          type="button"
                          disabled={confirming}
                          onClick={() => void handleConfirmBooking()}
                          className="rounded-lg bg-teal-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-60"
                        >
                          {confirming ? "Booking..." : "Confirm booking"}
                        </button>
                      </div>
                    ) : (
                      <p className="mt-1 text-xs text-slate-500">
                        Select a free slot above to enable confirmation.
                      </p>
                    )}
                  </div>
                </>
              ) : (
                <p className="mt-3 text-sm text-slate-500">
                  Choose a doctor session in step 1 to view available slots.
                </p>
              )}
            </section>
          </div>

          {/* Right column: Live Queue + My Appointments + Notifications */}
          <div className="space-y-4 lg:col-span-4">
            {watchedSessionId && (
              <LiveQueuePanel
                sessionId={watchedSessionId}
                queue={queueState}
                connected={connected}
              />
            )}

            <section className="flex max-h-[260px] flex-col rounded-xl border border-slate-200 bg-white p-4">
              <h2 className="text-sm font-semibold">My appointments</h2>
              <div className="mt-2.5 flex-1 space-y-2 overflow-y-auto pr-1">
                {appointments.length === 0 && (
                  <p className="text-xs text-slate-500">
                    No appointments yet.
                  </p>
                )}
                {appointments.map((appt) => (
                  <div
                    key={appt.id}
                    className="rounded-lg border border-slate-200 p-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-xs font-semibold">
                          #{appt.serial} · {formatTime(appt.slotTime)} —{" "}
                          {appt.session.doctor.user.name}
                        </p>
                        <p className="text-[11px] text-slate-600">
                          {appt.session.branch.name} ·{" "}
                          {formatDisplayDate(appt.session.sessionDate)}
                        </p>
                      </div>
                      <StatusBadge status={appt.status} />
                    </div>
                    {(appt.status === "BOOKED" ||
                      appt.status === "CHECKED_IN") && (
                      <button
                        type="button"
                        onClick={() => void handleCancel(appt.id)}
                        className="mt-2 text-xs font-medium text-rose-600 hover:underline"
                      >
                        Cancel
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </section>

            <section className="flex max-h-[200px] flex-col rounded-xl border border-slate-200 bg-white p-4">
              <h2 className="text-sm font-semibold">Notifications</h2>
              <div className="mt-2.5 flex-1 space-y-2 overflow-y-auto pr-1">
                {notifications.length === 0 && (
                  <p className="text-xs text-slate-500">
                    No notifications yet.
                  </p>
                )}
                {notifications.map((note) => (
                  <div
                    key={note.id}
                    className="rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2 text-xs text-slate-800"
                  >
                    {note.message}
                  </div>
                ))}
              </div>
            </section>
          </div>
        </div>
      </main>
    </div>
  );
}

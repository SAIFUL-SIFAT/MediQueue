import Link from "next/link";
import { Navbar } from "@/components/Navbar";

export default function Home() {
  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <Navbar user={null} />
      <main className="mx-auto flex max-w-4xl flex-col items-center px-6 py-24 text-center">
        <span className="inline-block rounded-full bg-teal-100 px-3 py-1 text-xs font-semibold tracking-wide text-teal-800 uppercase">
          MediQueue
        </span>
        <h1 className="mt-5 text-4xl font-bold tracking-tight text-slate-900 sm:text-5xl">
          Clinic booking &amp; live queue
        </h1>
        <p className="mt-4 max-w-xl text-base text-slate-600">
          Book verified doctor slots without double-booking, follow your serial
          number live without refreshing, and get instant schedule updates.
        </p>

        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <Link
            href="/login"
            className="rounded-lg bg-teal-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-teal-700"
          >
            Sign in
          </Link>
          <Link
            href="/register"
            className="rounded-lg border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
          >
            Create patient account
          </Link>
        </div>

        <div className="mt-14 grid w-full gap-4 text-left sm:grid-cols-3">
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <h2 className="font-semibold text-slate-900">Patients</h2>
            <p className="mt-1 text-sm text-slate-600">
              Find sessions, pick a free slot, cancel your booking, and track
              your serial live.
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <h2 className="font-semibold text-slate-900">Reception</h2>
            <p className="mt-1 text-sm text-slate-600">
              Check in arrivals, book by phone, mark no-shows, and delay or
              cancel branch sessions.
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <h2 className="font-semibold text-slate-900">Doctors</h2>
            <p className="mt-1 text-sm text-slate-600">
              Call the next checked-in patient safely, complete visits, and
              update your schedule.
            </p>
          </div>
        </div>
      </main>
    </div>
  );
}

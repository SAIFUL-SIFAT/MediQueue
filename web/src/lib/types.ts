export type UserRole = "PATIENT" | "RECEPTIONIST" | "DOCTOR";

export type SessionStatus =
  | "SCHEDULED"
  | "ACTIVE"
  | "DELAYED"
  | "CANCELLED"
  | "CLOSED";

export type AppointmentStatus =
  | "BOOKED"
  | "CHECKED_IN"
  | "IN_CONSULTATION"
  | "COMPLETED"
  | "CANCELLED"
  | "NO_SHOW";

export interface AuthUser {
  id: string;
  name: string;
  phone: string;
  role: UserRole;
  branchId: string | null;
}

export interface SessionSummary {
  id: string;
  sessionDate: string;
  startTime: string;
  endTime: string;
  slotMinutes: number;
  status: SessionStatus;
  delayMinutes: number;
  version: number;
  activeBookingCount: number;
  branch: {
    id: string;
    name: string;
    address: string;
  };
  doctor: {
    id: string;
    name: string;
    specialty: string;
  };
}

export interface SlotAvailability {
  slotTime: string;
  serial: number;
  available: boolean;
}

export interface AppointmentItem {
  id: string;
  sessionId: string;
  patientId: string;
  slotTime: string;
  serial: number;
  status: AppointmentStatus;
  createdAt: string;
  session: {
    id: string;
    sessionDate: string;
    startTime: string;
    endTime: string;
    slotMinutes: number;
    status: SessionStatus;
    delayMinutes: number;
    branch: {
      id: string;
      name: string;
      address: string;
    };
    doctor: {
      id: string;
      specialty: string;
      user: {
        id: string;
        name: string;
      };
    };
  };
}

export interface StaffAppointmentItem {
  id: string;
  sessionId: string;
  slotTime: string;
  serial: number;
  status: AppointmentStatus;
  patient: {
    id: string;
    name: string;
    phone: string;
  };
}

export interface NotificationItem {
  id: string;
  userId: string;
  message: string;
  readAt: string | null;
  createdAt: string;
}

export interface PublicQueueState {
  sessionId: string;
  status: SessionStatus;
  delayMinutes: number;
  currentSerial: number | null;
  checkedInSerials: number[];
}

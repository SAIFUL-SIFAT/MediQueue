export interface ComputedSlot {
  slotTime: string;
  serial: number;
}

export function normalizeTime(time: string): string | null {
  const match = /^(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(time.trim());
  if (!match) {
    return null;
  }
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  const seconds = match[3] ? Number(match[3]) : 0;
  if (hours > 23 || minutes > 59 || seconds > 59) {
    return null;
  }
  const hh = String(hours).padStart(2, '0');
  const mm = String(minutes).padStart(2, '0');
  const ss = String(seconds).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

export function parseTimeToMinutes(time: string): number {
  const normalized = normalizeTime(time);
  if (!normalized) {
    throw new Error(`Invalid time format: ${time}`);
  }
  const [hh, mm] = normalized.split(':').map(Number);
  return hh * 60 + mm;
}

export function formatMinutesToTime(totalMinutes: number): string {
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:00`;
}

export function computeSessionSlots(
  startTime: string,
  endTime: string,
  slotMinutes: number,
): ComputedSlot[] {
  if (slotMinutes <= 0) {
    return [];
  }
  const start = parseTimeToMinutes(startTime);
  const end = parseTimeToMinutes(endTime);
  const slots: ComputedSlot[] = [];
  let serial = 1;

  for (let current = start; current + slotMinutes <= end; current += slotMinutes) {
    slots.push({
      slotTime: formatMinutesToTime(current),
      serial,
    });
    serial += 1;
  }

  return slots;
}

export function findSlotSerial(
  startTime: string,
  endTime: string,
  slotMinutes: number,
  slotTime: string,
): { slotTime: string; serial: number } | null {
  const normalized = normalizeTime(slotTime);
  if (!normalized) {
    return null;
  }
  const slots = computeSessionSlots(startTime, endTime, slotMinutes);
  return slots.find((s) => s.slotTime === normalized) ?? null;
}

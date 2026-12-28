import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Not, Repository } from 'typeorm';
import { Appointment } from '../database/entities/appointment.entity.js';
import { DoctorSession } from '../database/entities/doctor-session.entity.js';
import { AppointmentStatus, SessionStatus } from '../database/enums.js';
import type { ListSessionsDto } from './dto/list-sessions.dto.js';
import { computeSessionSlots } from './slot-utils.js';

export interface SessionSummary {
  id: string;
  sessionDate: string;
  startTime: string;
  endTime: string;
  slotMinutes: number;
  status: SessionStatus;
  delayMinutes: number;
  version: number;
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

@Injectable()
export class SessionsService {
  constructor(
    @InjectRepository(DoctorSession)
    private readonly sessionRepo: Repository<DoctorSession>,
    @InjectRepository(Appointment)
    private readonly appointmentRepo: Repository<Appointment>,
  ) {}

  async listSessions(query: ListSessionsDto): Promise<SessionSummary[]> {
    const qb = this.sessionRepo
      .createQueryBuilder('session')
      .innerJoinAndSelect('session.branch', 'branch')
      .innerJoinAndSelect('session.doctor', 'doctor')
      .innerJoinAndSelect('doctor.user', 'doctorUser')
      .orderBy('session.sessionDate', 'ASC')
      .addOrderBy('session.startTime', 'ASC');

    if (query.branchId) {
      qb.andWhere('session.branchId = :branchId', { branchId: query.branchId });
    }
    if (query.date) {
      qb.andWhere('session.sessionDate = :date', { date: query.date });
    }

    const sessions = await qb.getMany();
    return sessions.map((session) => ({
      id: session.id,
      sessionDate: session.sessionDate,
      startTime: session.startTime,
      endTime: session.endTime,
      slotMinutes: session.slotMinutes,
      status: session.status,
      delayMinutes: session.delayMinutes,
      version: session.version,
      branch: {
        id: session.branch.id,
        name: session.branch.name,
        address: session.branch.address,
      },
      doctor: {
        id: session.doctor.id,
        name: session.doctor.user.name,
        specialty: session.doctor.specialty,
      },
    }));
  }

  async getSessionSlots(sessionId: string): Promise<{
    sessionId: string;
    status: SessionStatus;
    delayMinutes: number;
    slots: SlotAvailability[];
  }> {
    const session = await this.sessionRepo.findOne({
      where: { id: sessionId },
    });
    if (!session) {
      throw new NotFoundException('Session not found');
    }

    const activeAppointments = await this.appointmentRepo.find({
      where: {
        sessionId,
        status: Not(AppointmentStatus.CANCELLED),
      },
      select: { slotTime: true },
    });

    const takenSlots = new Set(activeAppointments.map((a) => a.slotTime));
    const isBookable =
      session.status !== SessionStatus.CANCELLED &&
      session.status !== SessionStatus.CLOSED;

    const slots = computeSessionSlots(
      session.startTime,
      session.endTime,
      session.slotMinutes,
    ).map((slot) => ({
      slotTime: slot.slotTime,
      serial: slot.serial,
      available: isBookable && !takenSlots.has(slot.slotTime),
    }));

    return {
      sessionId: session.id,
      status: session.status,
      delayMinutes: session.delayMinutes,
      slots,
    };
  }
}

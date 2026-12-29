import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, Not, Repository } from 'typeorm';
import type { AuthUser } from '../auth/auth.types.js';
import { Appointment } from '../database/entities/appointment.entity.js';
import { AuditLog } from '../database/entities/audit-log.entity.js';
import { DoctorSession } from '../database/entities/doctor-session.entity.js';
import { Doctor } from '../database/entities/doctor.entity.js';
import { Notification } from '../database/entities/notification.entity.js';
import {
  AppointmentStatus,
  SessionStatus,
  UserRole,
} from '../database/enums.js';
import { QueueService } from '../queue/queue.service.js';
import type { CancelSessionDto } from './dto/cancel-session.dto.js';
import type { DelaySessionDto } from './dto/delay-session.dto.js';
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

export interface PublicSessionInfo {
  id: string;
  doctorName: string;
  specialty: string;
  branchName: string;
  sessionDate: string;
  startTime: string;
  endTime: string;
  slotMinutes: number;
  status: SessionStatus;
  delayMinutes: number;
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

@Injectable()
export class SessionsService {
  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(DoctorSession)
    private readonly sessionRepo: Repository<DoctorSession>,
    @InjectRepository(Appointment)
    private readonly appointmentRepo: Repository<Appointment>,
    private readonly queueService: QueueService,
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
    } else {
      const todayDhaka = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Dhaka',
      }).format(new Date());
      qb.andWhere('session.sessionDate >= :todayDhaka', { todayDhaka });
    }

    const sessions = await qb.getMany();
    const sessionIds = sessions.map((s) => s.id);
    const countMap = new Map<string, number>();

    if (sessionIds.length > 0) {
      const counts = await this.appointmentRepo
        .createQueryBuilder('appointment')
        .select('appointment.sessionId', 'sessionId')
        .addSelect('COUNT(*)', 'cnt')
        .where('appointment.sessionId IN (:...sessionIds)', { sessionIds })
        .andWhere('appointment.status IN (:...statuses)', {
          statuses: [
            AppointmentStatus.BOOKED,
            AppointmentStatus.CHECKED_IN,
            AppointmentStatus.IN_CONSULTATION,
          ],
        })
        .groupBy('appointment.sessionId')
        .getRawMany<{ sessionId: string; cnt: string }>();

      for (const row of counts) {
        countMap.set(row.sessionId, Number(row.cnt));
      }
    }

    return sessions.map((session) => ({
      id: session.id,
      sessionDate: session.sessionDate,
      startTime: session.startTime,
      endTime: session.endTime,
      slotMinutes: session.slotMinutes,
      status: session.status,
      delayMinutes: session.delayMinutes,
      version: session.version,
      activeBookingCount: countMap.get(session.id) ?? 0,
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

  async getPublicSessionInfo(sessionId: string): Promise<PublicSessionInfo> {
    const session = await this.sessionRepo
      .createQueryBuilder('session')
      .innerJoinAndSelect('session.branch', 'branch')
      .innerJoinAndSelect('session.doctor', 'doctor')
      .innerJoinAndSelect('doctor.user', 'doctorUser')
      .where('session.id = :sessionId', { sessionId })
      .getOne();

    if (!session) {
      throw new NotFoundException('Session not found');
    }

    return {
      id: session.id,
      doctorName: session.doctor.user.name,
      specialty: session.doctor.specialty,
      branchName: session.branch.name,
      sessionDate: session.sessionDate,
      startTime: session.startTime,
      endTime: session.endTime,
      slotMinutes: session.slotMinutes,
      status: session.status,
      delayMinutes: session.delayMinutes,
    };
  }

  async getSessionAppointments(
    actor: AuthUser,
    sessionId: string,
  ): Promise<StaffAppointmentItem[]> {
    const session = await this.sessionRepo.findOne({
      where: { id: sessionId },
    });
    if (!session) {
      throw new NotFoundException('Session not found');
    }

    if (actor.role === UserRole.RECEPTIONIST) {
      if (session.branchId !== actor.branchId) {
        throw new ForbiddenException('Session belongs to another branch');
      }
    } else if (actor.role === UserRole.DOCTOR) {
      const doctor = await this.dataSource
        .getRepository(Doctor)
        .findOne({ where: { userId: actor.id } });
      if (!doctor || session.doctorId !== doctor.id) {
        throw new ForbiddenException(
          'Only the session doctor can view these appointments',
        );
      }
    } else {
      throw new ForbiddenException('Insufficient permissions');
    }

    const appointments = await this.appointmentRepo
      .createQueryBuilder('appointment')
      .innerJoinAndSelect('appointment.patient', 'patient')
      .where('appointment.sessionId = :sessionId', { sessionId })
      .orderBy('appointment.serial', 'ASC')
      .getMany();

    return appointments.map((appt) => ({
      id: appt.id,
      sessionId: appt.sessionId,
      slotTime: appt.slotTime,
      serial: appt.serial,
      status: appt.status,
      patient: {
        id: appt.patient.id,
        name: appt.patient.name,
        phone: appt.patient.phone,
      },
    }));
  }

  async delaySession(
    actor: AuthUser,
    sessionId: string,
    dto: DelaySessionDto,
  ): Promise<DoctorSession> {
    const saved = await this.dataSource.transaction(async (manager) => {
      const session = await this.lockAndAuthorizeSession(
        manager,
        actor,
        sessionId,
        dto.version,
      );

      if (
        session.status === SessionStatus.CANCELLED ||
        session.status === SessionStatus.CLOSED
      ) {
        throw new ConflictException('Cannot delay a cancelled or closed session');
      }

      const before = {
        status: session.status,
        delayMinutes: session.delayMinutes,
      };
      session.delayMinutes = dto.delayMinutes;
      session.status = SessionStatus.DELAYED;
      const updated = await manager.getRepository(DoctorSession).save(session);

      await manager.getRepository(AuditLog).save(
        manager.getRepository(AuditLog).create({
          actorId: actor.id,
          action: 'SESSION_DELAYED',
          entity: 'doctor_session',
          entityId: updated.id,
          changes: {
            before,
            after: {
              status: updated.status,
              delayMinutes: updated.delayMinutes,
            },
          },
          reason: dto.reason,
        }),
      );

      const message = `Your session on ${updated.sessionDate} (${updated.startTime}) is delayed by ${dto.delayMinutes} minutes. Reason: ${dto.reason}`;
      await this.notifyBookedPatients(manager, updated.id, message);

      return updated;
    });

    await this.queueService.emitSessionState(saved.id);
    return saved;
  }

  async cancelSession(
    actor: AuthUser,
    sessionId: string,
    dto: CancelSessionDto,
  ): Promise<DoctorSession> {
    const saved = await this.dataSource.transaction(async (manager) => {
      const session = await this.lockAndAuthorizeSession(
        manager,
        actor,
        sessionId,
        dto.version,
      );

      if (
        session.status === SessionStatus.CANCELLED ||
        session.status === SessionStatus.CLOSED
      ) {
        throw new ConflictException(
          'Session is already cancelled or closed',
        );
      }

      const before = {
        status: session.status,
        delayMinutes: session.delayMinutes,
      };
      session.status = SessionStatus.CANCELLED;
      const updated = await manager.getRepository(DoctorSession).save(session);

      await manager.getRepository(AuditLog).save(
        manager.getRepository(AuditLog).create({
          actorId: actor.id,
          action: 'SESSION_CANCELLED',
          entity: 'doctor_session',
          entityId: updated.id,
          changes: {
            before,
            after: {
              status: updated.status,
              delayMinutes: updated.delayMinutes,
            },
          },
          reason: dto.reason,
        }),
      );

      const message = `Your session on ${updated.sessionDate} (${updated.startTime}) has been cancelled. Reason: ${dto.reason}`;
      await this.notifyBookedPatients(manager, updated.id, message);

      return updated;
    });

    await this.queueService.emitSessionState(saved.id);
    return saved;
  }

  private async lockAndAuthorizeSession(
    manager: EntityManager,
    actor: AuthUser,
    sessionId: string,
    expectedVersion: number,
  ): Promise<DoctorSession> {
    const session = await manager
      .getRepository(DoctorSession)
      .createQueryBuilder('s')
      .setLock('pessimistic_write')
      .where('s.id = :id', { id: sessionId })
      .getOne();

    if (!session) {
      throw new NotFoundException('Session not found');
    }

    if (actor.role === UserRole.RECEPTIONIST) {
      if (session.branchId !== actor.branchId) {
        throw new ForbiddenException('Session belongs to another branch');
      }
    } else if (actor.role === UserRole.DOCTOR) {
      const doctor = await manager
        .getRepository(Doctor)
        .findOne({ where: { userId: actor.id } });
      if (!doctor || session.doctorId !== doctor.id) {
        throw new ForbiddenException(
          'Only the session doctor can modify this session',
        );
      }
    } else {
      throw new ForbiddenException('Insufficient permissions');
    }

    if (session.version !== expectedVersion) {
      throw new ConflictException('Session changed, reload');
    }

    return session;
  }

  private async notifyBookedPatients(
    manager: EntityManager,
    sessionId: string,
    message: string,
  ): Promise<void> {
    const affected = await manager.getRepository(Appointment).find({
      where: {
        sessionId,
        status: In([
          AppointmentStatus.BOOKED,
          AppointmentStatus.CHECKED_IN,
          AppointmentStatus.IN_CONSULTATION,
        ]),
      },
      select: { patientId: true },
    });

    const uniquePatientIds = [...new Set(affected.map((a) => a.patientId))];
    if (uniquePatientIds.length === 0) {
      return;
    }

    const notificationRepo = manager.getRepository(Notification);
    const rows = uniquePatientIds.map((userId) =>
      notificationRepo.create({ userId, message, readAt: null }),
    );
    await notificationRepo.save(rows);
  }
}

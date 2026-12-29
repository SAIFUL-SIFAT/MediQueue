import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import type { AuthUser } from '../auth/auth.types.js';
import { Appointment } from '../database/entities/appointment.entity.js';
import { DoctorSession } from '../database/entities/doctor-session.entity.js';
import { Doctor } from '../database/entities/doctor.entity.js';
import {
  AppointmentStatus,
  SessionStatus,
  UserRole,
} from '../database/enums.js';
import type { CallNextDto } from './dto/call-next.dto.js';
import {
  QueueEventsService,
  type PublicQueueState,
} from './queue-events.service.js';

@Injectable()
export class QueueService {
  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(DoctorSession)
    private readonly sessionRepo: Repository<DoctorSession>,
    @InjectRepository(Appointment)
    private readonly appointmentRepo: Repository<Appointment>,
    private readonly queueEvents: QueueEventsService,
  ) {}

  async checkIn(actor: AuthUser, appointmentId: string): Promise<Appointment> {
    if (actor.role !== UserRole.RECEPTIONIST) {
      throw new ForbiddenException('Only receptionists can check in patients');
    }

    const updated = await this.dataSource.transaction(async (manager) => {
      const apptRepo = manager.getRepository(Appointment);
      const appointment = await apptRepo
        .createQueryBuilder('a')
        .setLock('pessimistic_write')
        .where('a.id = :id', { id: appointmentId })
        .getOne();

      if (!appointment) {
        throw new NotFoundException('Appointment not found');
      }

      const session = await manager
        .getRepository(DoctorSession)
        .findOne({ where: { id: appointment.sessionId } });
      if (!session || session.branchId !== actor.branchId) {
        throw new ForbiddenException('Appointment belongs to another branch');
      }

      if (
        session.status === SessionStatus.CANCELLED ||
        session.status === SessionStatus.CLOSED
      ) {
        throw new ConflictException('Session is not active');
      }

      if (appointment.status !== AppointmentStatus.BOOKED) {
        throw new ConflictException(
          'Only BOOKED appointments can be checked in',
        );
      }

      appointment.status = AppointmentStatus.CHECKED_IN;
      return apptRepo.save(appointment);
    });

    await this.emitSessionState(updated.sessionId);
    return updated;
  }

  async markNoShow(
    actor: AuthUser,
    appointmentId: string,
  ): Promise<Appointment> {
    if (actor.role !== UserRole.RECEPTIONIST) {
      throw new ForbiddenException('Only receptionists can mark no-show');
    }

    const updated = await this.dataSource.transaction(async (manager) => {
      const apptRepo = manager.getRepository(Appointment);
      const appointment = await apptRepo
        .createQueryBuilder('a')
        .setLock('pessimistic_write')
        .where('a.id = :id', { id: appointmentId })
        .getOne();

      if (!appointment) {
        throw new NotFoundException('Appointment not found');
      }

      const session = await manager
        .getRepository(DoctorSession)
        .findOne({ where: { id: appointment.sessionId } });
      if (!session || session.branchId !== actor.branchId) {
        throw new ForbiddenException('Appointment belongs to another branch');
      }

      if (appointment.status !== AppointmentStatus.BOOKED) {
        throw new ConflictException(
          'Only BOOKED appointments can be marked no-show',
        );
      }

      appointment.status = AppointmentStatus.NO_SHOW;
      return apptRepo.save(appointment);
    });

    await this.emitSessionState(updated.sessionId);
    return updated;
  }

  async callNext(
    actor: AuthUser,
    sessionId: string,
    dto: CallNextDto,
  ): Promise<{
    sessionId: string;
    completedAppointmentId: string | null;
    currentAppointment: Appointment | null;
  }> {
    if (actor.role !== UserRole.DOCTOR) {
      throw new ForbiddenException('Only doctors can call next');
    }

    const result = await this.dataSource.transaction(async (manager) => {
      const sessionRepo = manager.getRepository(DoctorSession);
      const session = await sessionRepo
        .createQueryBuilder('s')
        .setLock('pessimistic_write')
        .where('s.id = :id', { id: sessionId })
        .getOne();

      if (!session) {
        throw new NotFoundException('Session not found');
      }

      const doctor = await manager
        .getRepository(Doctor)
        .findOne({ where: { userId: actor.id } });
      if (!doctor || session.doctorId !== doctor.id) {
        throw new ForbiddenException('Only the session doctor can call next');
      }

      if (
        session.status === SessionStatus.CANCELLED ||
        session.status === SessionStatus.CLOSED
      ) {
        throw new ConflictException('Session is not active');
      }

      const apptRepo = manager.getRepository(Appointment);
      const currentInConsultation = await apptRepo.findOne({
        where: {
          sessionId: session.id,
          status: AppointmentStatus.IN_CONSULTATION,
        },
      });

      const expectedId = dto.currentAppointmentId ?? null;
      const actualId = currentInConsultation?.id ?? null;
      if (expectedId !== actualId) {
        throw new ConflictException('Queue state changed, reload');
      }

      let completedAppointmentId: string | null = null;
      if (currentInConsultation) {
        currentInConsultation.status = AppointmentStatus.COMPLETED;
        await apptRepo.save(currentInConsultation);
        completedAppointmentId = currentInConsultation.id;
      }

      const nextCheckedIn = await apptRepo.findOne({
        where: {
          sessionId: session.id,
          status: AppointmentStatus.CHECKED_IN,
        },
        order: { serial: 'ASC' },
      });

      if (session.status === SessionStatus.SCHEDULED) {
        session.status = SessionStatus.ACTIVE;
        await sessionRepo.save(session);
      }

      if (!nextCheckedIn) {
        return {
          sessionId: session.id,
          completedAppointmentId,
          currentAppointment: null,
        };
      }

      nextCheckedIn.status = AppointmentStatus.IN_CONSULTATION;
      const savedNext = await apptRepo.save(nextCheckedIn);

      return {
        sessionId: session.id,
        completedAppointmentId,
        currentAppointment: savedNext,
      };
    });

    await this.emitSessionState(sessionId);
    return result;
  }

  async completeCurrent(
    actor: AuthUser,
    sessionId: string,
  ): Promise<{ sessionId: string; completedAppointmentId: string | null }> {
    if (actor.role !== UserRole.DOCTOR) {
      throw new ForbiddenException('Only doctors can complete a visit');
    }

    const result = await this.dataSource.transaction(async (manager) => {
      const session = await manager
        .getRepository(DoctorSession)
        .createQueryBuilder('s')
        .setLock('pessimistic_write')
        .where('s.id = :id', { id: sessionId })
        .getOne();

      if (!session) {
        throw new NotFoundException('Session not found');
      }

      const doctor = await manager
        .getRepository(Doctor)
        .findOne({ where: { userId: actor.id } });
      if (!doctor || session.doctorId !== doctor.id) {
        throw new ForbiddenException(
          'Only the session doctor can complete a visit',
        );
      }

      const apptRepo = manager.getRepository(Appointment);
      const currentInConsultation = await apptRepo.findOne({
        where: {
          sessionId: session.id,
          status: AppointmentStatus.IN_CONSULTATION,
        },
      });

      if (!currentInConsultation) {
        throw new ConflictException('No patient is currently in consultation');
      }

      currentInConsultation.status = AppointmentStatus.COMPLETED;
      await apptRepo.save(currentInConsultation);

      return {
        sessionId: session.id,
        completedAppointmentId: currentInConsultation.id,
      };
    });

    await this.emitSessionState(sessionId);
    return result;
  }

  async getPublicQueueState(sessionId: string): Promise<PublicQueueState> {
    const session = await this.sessionRepo.findOne({
      where: { id: sessionId },
    });
    if (!session) {
      throw new NotFoundException('Session not found');
    }

    const active = await this.appointmentRepo.find({
      where: [
        { sessionId, status: AppointmentStatus.IN_CONSULTATION },
        { sessionId, status: AppointmentStatus.CHECKED_IN },
      ],
      select: { serial: true, status: true },
      order: { serial: 'ASC' },
    });

    const current = active.find(
      (a) => a.status === AppointmentStatus.IN_CONSULTATION,
    );
    const checkedInSerials = active
      .filter((a) => a.status === AppointmentStatus.CHECKED_IN)
      .map((a) => a.serial);

    return {
      sessionId: session.id,
      status: session.status,
      delayMinutes: session.delayMinutes,
      currentSerial: current?.serial ?? null,
      checkedInSerials,
    };
  }

  async emitSessionState(sessionId: string): Promise<void> {
    const state = await this.getPublicQueueState(sessionId);
    this.queueEvents.emit(state);
  }
}

import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, QueryFailedError, Repository } from 'typeorm';
import type { AuthUser } from '../auth/auth.types.js';
import { Appointment } from '../database/entities/appointment.entity.js';
import { DoctorSession } from '../database/entities/doctor-session.entity.js';
import { User } from '../database/entities/user.entity.js';
import {
  AppointmentStatus,
  SessionStatus,
  UserRole,
} from '../database/enums.js';
import { findSlotSerial } from '../sessions/slot-utils.js';
import type { BookAppointmentDto } from './dto/book-appointment.dto.js';

interface PgDriverError {
  code?: string;
  constraint?: string;
}

@Injectable()
export class AppointmentsService {
  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(Appointment)
    private readonly appointmentRepo: Repository<Appointment>,
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
  ) {}

  async bookAppointment(
    actor: AuthUser,
    dto: BookAppointmentDto,
    rawIdempotencyKey?: string,
  ): Promise<Appointment> {
    const idempotencyKey = rawIdempotencyKey?.trim() || undefined;
    if (idempotencyKey && idempotencyKey.length > 128) {
      throw new BadRequestException('Idempotency-Key exceeds 128 characters');
    }

    const patientId = await this.resolvePatientId(actor, dto.patientPhone);

    try {
      return await this.dataSource.transaction(async (manager) => {
        const session = await manager
          .getRepository(DoctorSession)
          .createQueryBuilder('s')
          .setLock('pessimistic_read')
          .where('s.id = :id', { id: dto.sessionId })
          .getOne();

        if (!session) {
          throw new NotFoundException('Session not found');
        }

        if (
          actor.role === UserRole.RECEPTIONIST &&
          session.branchId !== actor.branchId
        ) {
          throw new ForbiddenException('Session belongs to another branch');
        }

        if (session.status === SessionStatus.CANCELLED) {
          throw new ConflictException('Session is cancelled');
        }
        if (session.status === SessionStatus.CLOSED) {
          throw new ConflictException('Session is closed');
        }

        const apptRepo = manager.getRepository(Appointment);

        if (idempotencyKey) {
          const existing = await apptRepo.findOne({
            where: { patientId, idempotencyKey },
          });
          if (existing) {
            return existing;
          }
        }

        const matchedSlot = findSlotSerial(
          session.startTime,
          session.endTime,
          session.slotMinutes,
          dto.slotTime,
        );
        if (!matchedSlot) {
          throw new BadRequestException('Invalid slot time for this session');
        }

        const created = apptRepo.create({
          sessionId: session.id,
          patientId,
          slotTime: matchedSlot.slotTime,
          serial: matchedSlot.serial,
          status: AppointmentStatus.BOOKED,
          idempotencyKey: idempotencyKey ?? null,
        });

        return await apptRepo.save(created);
      });
    } catch (error: unknown) {
      if (error instanceof QueryFailedError) {
        const driverError = error.driverError as PgDriverError | undefined;
        if (driverError?.code === '23505') {
          if (
            driverError.constraint === 'UQ_appointments_patient_idempotency' &&
            idempotencyKey
          ) {
            const existing = await this.appointmentRepo.findOne({
              where: { patientId, idempotencyKey },
            });
            if (existing) {
              return existing;
            }
          }
          if (
            driverError.constraint === 'UQ_appointments_session_slot_active'
          ) {
            throw new ConflictException('Slot already taken');
          }
          if (
            driverError.constraint === 'UQ_appointments_session_patient_active'
          ) {
            throw new ConflictException(
              'Patient already has an active booking in this session',
            );
          }
        }
      }
      throw error;
    }
  }

  async findPatientByPhone(
    phone: string,
  ): Promise<{ id: string; name: string; phone: string }> {
    const patient = await this.userRepo.findOne({
      where: { phone: phone.trim(), role: UserRole.PATIENT },
      select: { id: true, name: true, phone: true },
    });
    if (!patient) {
      throw new NotFoundException('No registered patient found with this phone');
    }
    return patient;
  }

  async listMine(patientId: string): Promise<Appointment[]> {
    return this.appointmentRepo
      .createQueryBuilder('appointment')
      .innerJoinAndSelect('appointment.session', 'session')
      .innerJoinAndSelect('session.branch', 'branch')
      .innerJoinAndSelect('session.doctor', 'doctor')
      .innerJoin('doctor.user', 'doctorUser')
      .addSelect(['doctorUser.id', 'doctorUser.name'])
      .where('appointment.patientId = :patientId', { patientId })
      .orderBy('appointment.createdAt', 'DESC')
      .getMany();
  }

  async cancelAppointment(
    actor: AuthUser,
    appointmentId: string,
  ): Promise<Appointment> {
    return this.dataSource.transaction(async (manager) => {
      const apptRepo = manager.getRepository(Appointment);
      const appointment = await apptRepo
        .createQueryBuilder('a')
        .setLock('pessimistic_write')
        .where('a.id = :id', { id: appointmentId })
        .getOne();

      if (!appointment) {
        throw new NotFoundException('Appointment not found');
      }

      if (actor.role === UserRole.PATIENT) {
        if (appointment.patientId !== actor.id) {
          throw new ForbiddenException(
            'Cannot cancel another patient appointment',
          );
        }
      } else if (actor.role === UserRole.RECEPTIONIST) {
        const session = await manager
          .getRepository(DoctorSession)
          .findOne({ where: { id: appointment.sessionId } });
        if (!session || session.branchId !== actor.branchId) {
          throw new ForbiddenException(
            'Appointment belongs to another branch',
          );
        }
      } else {
        throw new ForbiddenException('Insufficient permissions');
      }

      if (
        appointment.status !== AppointmentStatus.BOOKED &&
        appointment.status !== AppointmentStatus.CHECKED_IN
      ) {
        throw new ConflictException(
          'Appointment cannot be cancelled in its current status',
        );
      }

      appointment.status = AppointmentStatus.CANCELLED;
      return apptRepo.save(appointment);
    });
  }

  private async resolvePatientId(
    actor: AuthUser,
    patientPhone?: string,
  ): Promise<string> {
    if (actor.role === UserRole.PATIENT) {
      if (patientPhone) {
        throw new ForbiddenException(
          'Patients can only book for themselves',
        );
      }
      return actor.id;
    }

    if (actor.role === UserRole.RECEPTIONIST) {
      if (!patientPhone) {
        throw new BadRequestException(
          'patientPhone is required when booking as receptionist',
        );
      }
      const patient = await this.userRepo.findOne({
        where: { phone: patientPhone, role: UserRole.PATIENT },
      });
      if (!patient) {
        throw new NotFoundException('Registered patient not found');
      }
      return patient.id;
    }

    throw new ForbiddenException('Insufficient permissions');
  }
}

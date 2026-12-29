import { ConflictException, ForbiddenException } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import * as bcrypt from 'bcrypt';
import { firstValueFrom, take, toArray } from 'rxjs';
import { DataSource } from 'typeorm';
import { AppointmentsService } from '../appointments/appointments.service.js';
import type { AuthUser } from '../auth/auth.types.js';
import { buildDataSourceOptions } from '../database/data-source.js';
import {
  Appointment,
  Branch,
  Doctor,
  DoctorSession,
  User,
} from '../database/entities/index.js';
import {
  AppointmentStatus,
  SessionStatus,
  UserRole,
} from '../database/enums.js';
import {
  QueueEventsService,
  type PublicQueueState,
} from './queue-events.service.js';
import { QueueService } from './queue.service.js';

describe('Queue & Live Updates (PostgreSQL integration)', () => {
  let moduleRef: TestingModule;
  let dataSource: DataSource;
  let queueService: QueueService;
  let queueEvents: QueueEventsService;
  let appointmentsService: AppointmentsService;

  let branchA: Branch;
  let branchB: Branch;
  let doctor: Doctor;
  let doctorAuth: AuthUser;
  let receptionistA: AuthUser;
  let receptionistB: AuthUser;
  let patient1: AuthUser;
  let patient2: AuthUser;
  let session: DoctorSession;
  const createdUserIds: string[] = [];

  beforeAll(async () => {
    moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true }),
        TypeOrmModule.forRootAsync({
          inject: [ConfigService],
          useFactory: (configService: ConfigService) =>
            buildDataSourceOptions(configService),
        }),
        TypeOrmModule.forFeature([Appointment, DoctorSession, Doctor, User]),
      ],
      providers: [QueueService, QueueEventsService, AppointmentsService],
    }).compile();

    dataSource = moduleRef.get(DataSource);
    queueService = moduleRef.get(QueueService);
    queueEvents = moduleRef.get(QueueEventsService);
    appointmentsService = moduleRef.get(AppointmentsService);

    const passwordHash = await bcrypt.hash('TestPass123!', 4);
    const suffix = Date.now().toString().slice(-6);

    branchA = await dataSource.getRepository(Branch).save({
      name: `Queue Branch A ${suffix}`,
      address: '10 Queue St',
    });
    branchB = await dataSource.getRepository(Branch).save({
      name: `Queue Branch B ${suffix}`,
      address: '20 Other St',
    });

    const userRepo = dataSource.getRepository(User);
    const docUser = await userRepo.save({
      name: 'Dr. Queue',
      phone: `+88016${suffix}01`,
      passwordHash,
      role: UserRole.DOCTOR,
      branchId: branchA.id,
    });
    const recA = await userRepo.save({
      name: 'Rec A',
      phone: `+88016${suffix}02`,
      passwordHash,
      role: UserRole.RECEPTIONIST,
      branchId: branchA.id,
    });
    const recB = await userRepo.save({
      name: 'Rec B',
      phone: `+88016${suffix}03`,
      passwordHash,
      role: UserRole.RECEPTIONIST,
      branchId: branchB.id,
    });
    const p1 = await userRepo.save({
      name: 'Queue Patient 1',
      phone: `+88016${suffix}04`,
      passwordHash,
      role: UserRole.PATIENT,
      branchId: null,
    });
    const p2 = await userRepo.save({
      name: 'Queue Patient 2',
      phone: `+88016${suffix}05`,
      passwordHash,
      role: UserRole.PATIENT,
      branchId: null,
    });

    createdUserIds.push(docUser.id, recA.id, recB.id, p1.id, p2.id);

    doctor = await dataSource.getRepository(Doctor).save({
      userId: docUser.id,
      specialty: 'Internal Medicine',
    });

    session = await dataSource.getRepository(DoctorSession).save({
      doctorId: doctor.id,
      branchId: branchA.id,
      sessionDate: '2026-12-31',
      startTime: '09:00:00',
      endTime: '11:00:00',
      slotMinutes: 15,
      status: SessionStatus.SCHEDULED,
      delayMinutes: 0,
    });

    const toAuth = (u: User): AuthUser => ({
      id: u.id,
      name: u.name,
      phone: u.phone,
      role: u.role,
      branchId: u.branchId,
    });

    doctorAuth = toAuth(docUser);
    receptionistA = toAuth(recA);
    receptionistB = toAuth(recB);
    patient1 = toAuth(p1);
    patient2 = toAuth(p2);
  });

  afterAll(async () => {
    if (dataSource?.isInitialized) {
      await dataSource
        .getRepository(Appointment)
        .delete({ sessionId: session.id });
      await dataSource
        .getRepository(DoctorSession)
        .delete({ id: session.id });
      await dataSource.getRepository(Doctor).delete({ id: doctor.id });
      await dataSource.getRepository(User).delete(createdUserIds);
      await dataSource.getRepository(Branch).delete([branchA.id, branchB.id]);
    }
    await moduleRef.close();
  });

  beforeEach(async () => {
    await dataSource
      .getRepository(Appointment)
      .delete({ sessionId: session.id });
    await dataSource
      .getRepository(DoctorSession)
      .update({ id: session.id }, { status: SessionStatus.SCHEDULED });
  });

  it('enforces branch on check-in and orders checked-in patients by serial', async () => {
    const appt1 = await appointmentsService.bookAppointment(
      patient1,
      { sessionId: session.id, slotTime: '09:00' },
      'q-1',
    );
    const appt2 = await appointmentsService.bookAppointment(
      patient2,
      { sessionId: session.id, slotTime: '09:15' },
      'q-2',
    );

    await expect(
      queueService.checkIn(receptionistB, appt1.id),
    ).rejects.toThrow(ForbiddenException);

    // Late arrival order: serial #2 checks in first, then serial #1 checks in
    await queueService.checkIn(receptionistA, appt2.id);
    await queueService.checkIn(receptionistA, appt1.id);

    const called = await queueService.callNext(doctorAuth, session.id, {});
    expect(called.currentAppointment?.id).toBe(appt1.id);
    expect(called.currentAppointment?.serial).toBe(1);
    expect(called.currentAppointment?.status).toBe(
      AppointmentStatus.IN_CONSULTATION,
    );
  });

  it('allows only 1 of 2 simultaneous call-next requests and emits non-PII SSE state', async () => {
    const appt1 = await appointmentsService.bookAppointment(
      patient1,
      { sessionId: session.id, slotTime: '09:00' },
      'sim-1',
    );
    const appt2 = await appointmentsService.bookAppointment(
      patient2,
      { sessionId: session.id, slotTime: '09:15' },
      'sim-2',
    );
    await queueService.checkIn(receptionistA, appt1.id);
    await queueService.checkIn(receptionistA, appt2.id);

    const eventsPromise = firstValueFrom(
      queueEvents.streamSession(session.id).pipe(take(2), toArray()),
    );

    const results = await Promise.allSettled([
      queueService.callNext(doctorAuth, session.id, {}),
      queueService.callNext(doctorAuth, session.id, {}),
    ]);

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');

    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(rejected[0].reason).toBeInstanceOf(ConflictException);

    await queueService.completeCurrent(doctorAuth, session.id);

    const events = await eventsPromise;
    expect(events).toHaveLength(2);
    const firstState = events[0].data as PublicQueueState;
    expect(firstState).toEqual({
      sessionId: session.id,
      status: SessionStatus.ACTIVE,
      delayMinutes: 0,
      currentSerial: 1,
      checkedInSerials: [2],
    });
    const secondState = events[1].data as PublicQueueState;
    expect(secondState).toEqual({
      sessionId: session.id,
      status: SessionStatus.ACTIVE,
      delayMinutes: 0,
      currentSerial: null,
      checkedInSerials: [2],
    });
  });
});

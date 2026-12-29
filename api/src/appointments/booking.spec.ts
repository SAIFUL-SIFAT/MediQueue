import { ConflictException, ForbiddenException } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import * as bcrypt from 'bcrypt';
import { DataSource } from 'typeorm';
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
import { QueueEventsService } from '../queue/queue-events.service.js';
import { QueueService } from '../queue/queue.service.js';
import { SessionsService } from '../sessions/sessions.service.js';
import { AppointmentsService } from './appointments.service.js';

describe('Booking & Cancellation (PostgreSQL integration)', () => {
  let moduleRef: TestingModule;
  let dataSource: DataSource;
  let appointmentsService: AppointmentsService;
  let sessionsService: SessionsService;

  let testBranch: Branch;
  let testDoctorUser: User;
  let testDoctor: Doctor;
  let testSession: DoctorSession;
  let testPatients: AuthUser[] = [];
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
        TypeOrmModule.forFeature([Appointment, DoctorSession, User]),
      ],
      providers: [
        AppointmentsService,
        SessionsService,
        QueueService,
        QueueEventsService,
      ],
    }).compile();

    dataSource = moduleRef.get(DataSource);
    appointmentsService = moduleRef.get(AppointmentsService);
    sessionsService = moduleRef.get(SessionsService);

    const passwordHash = await bcrypt.hash('TestPass123!', 4);
    const suffix = Date.now().toString();

    testBranch = await dataSource.getRepository(Branch).save({
      name: `Test Branch ${suffix}`,
      address: '99 Test Ave',
    });

    testDoctorUser = await dataSource.getRepository(User).save({
      name: 'Dr. Test',
      phone: `+8801999${suffix.slice(-6)}00`,
      passwordHash,
      role: UserRole.DOCTOR,
      branchId: testBranch.id,
    });
    createdUserIds.push(testDoctorUser.id);

    testDoctor = await dataSource.getRepository(Doctor).save({
      userId: testDoctorUser.id,
      specialty: 'General Medicine',
    });

    testSession = await dataSource.getRepository(DoctorSession).save({
      doctorId: testDoctor.id,
      branchId: testBranch.id,
      sessionDate: '2026-12-30',
      startTime: '09:00:00',
      endTime: '12:00:00',
      slotMinutes: 15,
      status: SessionStatus.SCHEDULED,
      delayMinutes: 0,
    });

    const userRepo = dataSource.getRepository(User);
    const patientEntities = await userRepo.save(
      Array.from({ length: 20 }, (_, i) =>
        userRepo.create({
          name: `Test Patient ${i + 1}`,
          phone: `+88018${suffix.slice(-5)}${String(i).padStart(3, '0')}`,
          passwordHash,
          role: UserRole.PATIENT,
          branchId: null,
        }),
      ),
    );

    testPatients = patientEntities.map((u) => {
      createdUserIds.push(u.id);
      return {
        id: u.id,
        name: u.name,
        phone: u.phone,
        role: u.role,
        branchId: u.branchId,
      };
    });
  });

  afterAll(async () => {
    if (dataSource?.isInitialized) {
      await dataSource
        .getRepository(Appointment)
        .delete({ sessionId: testSession.id });
      await dataSource
        .getRepository(DoctorSession)
        .delete({ id: testSession.id });
      await dataSource.getRepository(Doctor).delete({ id: testDoctor.id });
      if (createdUserIds.length > 0) {
        await dataSource.getRepository(User).delete(createdUserIds);
      }
      await dataSource.getRepository(Branch).delete({ id: testBranch.id });
    }
    await moduleRef?.close();
  });

  beforeEach(async () => {
    await dataSource
      .getRepository(Appointment)
      .delete({ sessionId: testSession.id });
  });

  it('lists 12 slots for a 3-hour 15-min session and updates availability', async () => {
    const before = await sessionsService.getSessionSlots(testSession.id);
    expect(before.slots).toHaveLength(12);
    expect(before.slots[0]).toEqual({
      slotTime: '09:00:00',
      serial: 1,
      available: true,
    });

    await appointmentsService.bookAppointment(
      testPatients[0],
      { sessionId: testSession.id, slotTime: '09:00' },
      'slot-check-key',
    );

    const after = await sessionsService.getSessionSlots(testSession.id);
    expect(after.slots[0].available).toBe(false);
    expect(after.slots[1].available).toBe(true);
  });

  it('allows exactly 1 booking out of 20 parallel requests for the same slot', async () => {
    const results = await Promise.allSettled(
      testPatients.map((patient, index) =>
        appointmentsService.bookAppointment(
          patient,
          { sessionId: testSession.id, slotTime: '09:00' },
          `parallel-${index}`,
        ),
      ),
    );

    const fulfilled = results.filter(
      (r): r is PromiseFulfilledResult<Appointment> => r.status === 'fulfilled',
    );
    const rejected = results.filter(
      (r): r is PromiseRejectedResult => r.status === 'rejected',
    );

    expect(fulfilled).toHaveLength(1);
    expect(fulfilled[0].value.serial).toBe(1);
    expect(rejected).toHaveLength(19);
    for (const r of rejected) {
      expect(r.reason).toBeInstanceOf(ConflictException);
    }
  });

  it('returns the original booking on idempotent retry and blocks double-booking another slot', async () => {
    const patient = testPatients[0];
    const first = await appointmentsService.bookAppointment(
      patient,
      { sessionId: testSession.id, slotTime: '09:15' },
      'retry-key-1',
    );

    const retry = await appointmentsService.bookAppointment(
      patient,
      { sessionId: testSession.id, slotTime: '09:15' },
      'retry-key-1',
    );

    expect(retry.id).toBe(first.id);
    expect(retry.serial).toBe(2);

    await expect(
      appointmentsService.bookAppointment(
        patient,
        { sessionId: testSession.id, slotTime: '09:30' },
        'different-key-2',
      ),
    ).rejects.toThrow(ConflictException);
  });

  it("blocks cancelling another patient's booking and frees the slot on owner cancel", async () => {
    const owner = testPatients[0];
    const other = testPatients[1];

    const booking = await appointmentsService.bookAppointment(
      owner,
      { sessionId: testSession.id, slotTime: '10:00' },
      'cancel-test-1',
    );

    await expect(
      appointmentsService.cancelAppointment(other, booking.id),
    ).rejects.toThrow(ForbiddenException);

    const cancelled = await appointmentsService.cancelAppointment(
      owner,
      booking.id,
    );
    expect(cancelled.status).toBe(AppointmentStatus.CANCELLED);

    const rebooked = await appointmentsService.bookAppointment(
      other,
      { sessionId: testSession.id, slotTime: '10:00' },
      'cancel-test-2',
    );
    expect(rebooked.patientId).toBe(other.id);
    expect(rebooked.serial).toBe(5);
  });
});

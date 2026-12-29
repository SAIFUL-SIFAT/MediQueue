import { ConflictException, ForbiddenException } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import * as bcrypt from 'bcrypt';
import { DataSource } from 'typeorm';
import { AppointmentsService } from '../appointments/appointments.service.js';
import type { AuthUser } from '../auth/auth.types.js';
import { buildDataSourceOptions } from '../database/data-source.js';
import {
  Appointment,
  AuditLog,
  Branch,
  Doctor,
  DoctorSession,
  Notification,
  User,
} from '../database/entities/index.js';
import { SessionStatus, UserRole } from '../database/enums.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { QueueEventsService } from '../queue/queue-events.service.js';
import { QueueService } from '../queue/queue.service.js';
import { SessionsService } from './sessions.service.js';

describe('Schedule changes, Notifications, and Audit Log (PostgreSQL integration)', () => {
  let moduleRef: TestingModule;
  let dataSource: DataSource;
  let sessionsService: SessionsService;
  let appointmentsService: AppointmentsService;
  let notificationsService: NotificationsService;

  let branchA: Branch;
  let branchB: Branch;
  let doctor: Doctor;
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
        TypeOrmModule.forFeature([
          DoctorSession,
          Appointment,
          Doctor,
          AuditLog,
          Notification,
          User,
        ]),
      ],
      providers: [
        SessionsService,
        AppointmentsService,
        QueueService,
        QueueEventsService,
        NotificationsService,
      ],
    }).compile();

    dataSource = moduleRef.get(DataSource);
    sessionsService = moduleRef.get(SessionsService);
    appointmentsService = moduleRef.get(AppointmentsService);
    notificationsService = moduleRef.get(NotificationsService);

    const passwordHash = await bcrypt.hash('TestPass123!', 4);
    const suffix = Date.now().toString().slice(-6);

    branchA = await dataSource.getRepository(Branch).save({
      name: `Sched Branch A ${suffix}`,
      address: '10 Sched Ave',
    });
    branchB = await dataSource.getRepository(Branch).save({
      name: `Sched Branch B ${suffix}`,
      address: '20 Other Ave',
    });

    const userRepo = dataSource.getRepository(User);
    const docUser = await userRepo.save({
      name: 'Dr. Schedule',
      phone: `+88015${suffix}01`,
      passwordHash,
      role: UserRole.DOCTOR,
      branchId: branchA.id,
    });
    const recA = await userRepo.save({
      name: 'Sched Rec A',
      phone: `+88015${suffix}02`,
      passwordHash,
      role: UserRole.RECEPTIONIST,
      branchId: branchA.id,
    });
    const recB = await userRepo.save({
      name: 'Sched Rec B',
      phone: `+88015${suffix}03`,
      passwordHash,
      role: UserRole.RECEPTIONIST,
      branchId: branchB.id,
    });
    const p1 = await userRepo.save({
      name: 'Sched Patient 1',
      phone: `+88015${suffix}04`,
      passwordHash,
      role: UserRole.PATIENT,
      branchId: null,
    });
    const p2 = await userRepo.save({
      name: 'Sched Patient 2',
      phone: `+88015${suffix}05`,
      passwordHash,
      role: UserRole.PATIENT,
      branchId: null,
    });

    createdUserIds.push(docUser.id, recA.id, recB.id, p1.id, p2.id);

    doctor = await dataSource.getRepository(Doctor).save({
      userId: docUser.id,
      specialty: 'Dermatology',
    });

    session = await dataSource.getRepository(DoctorSession).save({
      doctorId: doctor.id,
      branchId: branchA.id,
      sessionDate: '2027-01-02',
      startTime: '10:00:00',
      endTime: '12:00:00',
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

    receptionistA = toAuth(recA);
    receptionistB = toAuth(recB);
    patient1 = toAuth(p1);
    patient2 = toAuth(p2);
  });

  afterAll(async () => {
    if (dataSource?.isInitialized) {
      await dataSource
        .getRepository(AuditLog)
        .delete({ entityId: session.id });
      await dataSource
        .getRepository(Notification)
        .delete({ userId: patient1.id });
      await dataSource
        .getRepository(Notification)
        .delete({ userId: patient2.id });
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
      .getRepository(AuditLog)
      .delete({ entityId: session.id });
    await dataSource
      .getRepository(Notification)
      .delete({ userId: patient1.id });
    await dataSource
      .getRepository(Notification)
      .delete({ userId: patient2.id });
    await dataSource
      .getRepository(Appointment)
      .delete({ sessionId: session.id });
    await dataSource
      .getRepository(DoctorSession)
      .update(
        { id: session.id },
        { status: SessionStatus.SCHEDULED, delayMinutes: 0, version: 1 },
      );
  });

  it('delays a session with audit log and notifies booked patients only', async () => {
    await appointmentsService.bookAppointment(
      patient1,
      { sessionId: session.id, slotTime: '10:00' },
      'sched-delay-1',
    );

    await expect(
      sessionsService.delaySession(receptionistB, session.id, {
        delayMinutes: 20,
        reason: 'Wrong branch attempt',
        version: 1,
      }),
    ).rejects.toThrow(ForbiddenException);

    const updated = await sessionsService.delaySession(
      receptionistA,
      session.id,
      {
        delayMinutes: 30,
        reason: 'Traffic delay',
        version: 1,
      },
    );

    expect(updated.status).toBe(SessionStatus.DELAYED);
    expect(updated.delayMinutes).toBe(30);
    expect(updated.version).toBe(2);

    // Stale version rejected with 409
    await expect(
      sessionsService.delaySession(receptionistA, session.id, {
        delayMinutes: 45,
        reason: 'Stale edit',
        version: 1,
      }),
    ).rejects.toThrow(ConflictException);

    const logs = await dataSource
      .getRepository(AuditLog)
      .find({ where: { entityId: session.id } });
    expect(logs).toHaveLength(1);
    expect(logs[0].action).toBe('SESSION_DELAYED');
    expect(logs[0].actorId).toBe(receptionistA.id);
    expect(logs[0].reason).toBe('Traffic delay');

    const p1Notes = await notificationsService.listForUser(patient1.id);
    const p2Notes = await notificationsService.listForUser(patient2.id);
    expect(p1Notes).toHaveLength(1);
    expect(p1Notes[0].message).toContain('delayed by 30 minutes');
    expect(p2Notes).toHaveLength(0);
  });

  it('cancels a session, notifies booked patients, and rejects new bookings', async () => {
    await appointmentsService.bookAppointment(
      patient1,
      { sessionId: session.id, slotTime: '10:15' },
      'sched-cancel-1',
    );

    const cancelled = await sessionsService.cancelSession(
      receptionistA,
      session.id,
      {
        reason: 'Doctor emergency',
        version: 1,
      },
    );

    expect(cancelled.status).toBe(SessionStatus.CANCELLED);

    const logs = await dataSource
      .getRepository(AuditLog)
      .find({ where: { entityId: session.id } });
    expect(logs).toHaveLength(1);
    expect(logs[0].action).toBe('SESSION_CANCELLED');
    expect(logs[0].reason).toBe('Doctor emergency');

    const notes = await notificationsService.listForUser(patient1.id);
    expect(notes).toHaveLength(1);
    expect(notes[0].message).toContain('has been cancelled');

    await expect(
      appointmentsService.bookAppointment(
        patient2,
        { sessionId: session.id, slotTime: '10:30' },
        'sched-after-cancel',
      ),
    ).rejects.toThrow(ConflictException);
  });
});

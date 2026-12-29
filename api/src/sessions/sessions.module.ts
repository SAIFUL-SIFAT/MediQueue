import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../auth/auth.module.js';
import { Appointment } from '../database/entities/appointment.entity.js';
import { AuditLog } from '../database/entities/audit-log.entity.js';
import { DoctorSession } from '../database/entities/doctor-session.entity.js';
import { Doctor } from '../database/entities/doctor.entity.js';
import { Notification } from '../database/entities/notification.entity.js';
import { QueueModule } from '../queue/queue.module.js';
import { SessionsController } from './sessions.controller.js';
import { SessionsService } from './sessions.service.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      DoctorSession,
      Appointment,
      Doctor,
      AuditLog,
      Notification,
    ]),
    AuthModule,
    QueueModule,
  ],
  controllers: [SessionsController],
  providers: [SessionsService],
  exports: [SessionsService],
})
export class SessionsModule {}

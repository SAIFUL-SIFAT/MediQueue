import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../auth/auth.module.js';
import { Appointment } from '../database/entities/appointment.entity.js';
import { DoctorSession } from '../database/entities/doctor-session.entity.js';
import { User } from '../database/entities/user.entity.js';
import { QueueModule } from '../queue/queue.module.js';
import { AppointmentsController } from './appointments.controller.js';
import { AppointmentsService } from './appointments.service.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([Appointment, DoctorSession, User]),
    AuthModule,
    QueueModule,
  ],
  controllers: [AppointmentsController],
  providers: [AppointmentsService],
  exports: [AppointmentsService],
})
export class AppointmentsModule {}

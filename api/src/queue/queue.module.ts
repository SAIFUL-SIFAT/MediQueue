import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Appointment } from '../database/entities/appointment.entity.js';
import { DoctorSession } from '../database/entities/doctor-session.entity.js';
import { Doctor } from '../database/entities/doctor.entity.js';
import { QueueEventsService } from './queue-events.service.js';
import { QueueService } from './queue.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([Appointment, DoctorSession, Doctor])],
  providers: [QueueService, QueueEventsService],
  exports: [QueueService, QueueEventsService],
})
export class QueueModule {}

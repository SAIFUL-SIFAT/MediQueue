import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { AppointmentStatus } from '../enums.js';
import { DoctorSession } from './doctor-session.entity.js';
import { User } from './user.entity.js';

@Entity('appointments')
@Index('UQ_appointments_session_slot_active', ['sessionId', 'slotTime'], {
  unique: true,
  where: `"status" <> 'CANCELLED'`,
})
@Index('UQ_appointments_session_patient_active', ['sessionId', 'patientId'], {
  unique: true,
  where: `"status" <> 'CANCELLED'`,
})
@Index('UQ_appointments_session_in_consultation', ['sessionId'], {
  unique: true,
  where: `"status" = 'IN_CONSULTATION'`,
})
@Index('UQ_appointments_patient_idempotency', ['patientId', 'idempotencyKey'], {
  unique: true,
  where: `"idempotency_key" IS NOT NULL`,
})
export class Appointment {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'session_id', type: 'uuid' })
  sessionId: string;

  @ManyToOne(() => DoctorSession, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'session_id' })
  session: DoctorSession;

  @Column({ name: 'patient_id', type: 'uuid' })
  patientId: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'patient_id' })
  patient: User;

  @Column({ name: 'slot_time', type: 'time' })
  slotTime: string;

  @Column({ type: 'int' })
  serial: number;

  @Column({
    type: 'enum',
    enum: AppointmentStatus,
    enumName: 'appointment_status_enum',
    default: AppointmentStatus.BOOKED,
  })
  status: AppointmentStatus;

  @Column({
    name: 'idempotency_key',
    type: 'varchar',
    length: 128,
    nullable: true,
  })
  idempotencyKey: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}

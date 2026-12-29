import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import type { AuthUser } from '../auth/auth.types.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import { Roles } from '../auth/decorators/roles.decorator.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import type { Appointment } from '../database/entities/appointment.entity.js';
import { UserRole } from '../database/enums.js';
import { QueueService } from '../queue/queue.service.js';
import { AppointmentsService } from './appointments.service.js';
import { BookAppointmentDto } from './dto/book-appointment.dto.js';

@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('appointments')
export class AppointmentsController {
  constructor(
    private readonly appointmentsService: AppointmentsService,
    private readonly queueService: QueueService,
  ) {}

  @Roles(UserRole.PATIENT, UserRole.RECEPTIONIST)
  @Post()
  async book(
    @CurrentUser() user: AuthUser,
    @Body() dto: BookAppointmentDto,
    @Headers('idempotency-key') idempotencyKey?: string,
  ): Promise<Appointment> {
    const booked = await this.appointmentsService.bookAppointment(
      user,
      dto,
      idempotencyKey,
    );
    await this.queueService.emitSessionState(booked.sessionId);
    return booked;
  }

  @Roles(UserRole.PATIENT)
  @Get('mine')
  mine(@CurrentUser() user: AuthUser): Promise<Appointment[]> {
    return this.appointmentsService.listMine(user.id);
  }

  @Roles(UserRole.RECEPTIONIST)
  @Get('patient-by-phone')
  patientByPhone(
    @Query('phone') phone: string,
  ): Promise<{ id: string; name: string; phone: string }> {
    return this.appointmentsService.findPatientByPhone(phone ?? '');
  }

  @Roles(UserRole.PATIENT, UserRole.RECEPTIONIST)
  @Patch(':id/cancel')
  async cancel(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<Appointment> {
    const cancelled = await this.appointmentsService.cancelAppointment(user, id);
    await this.queueService.emitSessionState(cancelled.sessionId);
    return cancelled;
  }

  @Roles(UserRole.RECEPTIONIST)
  @Patch(':id/check-in')
  checkIn(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<Appointment> {
    return this.queueService.checkIn(user, id);
  }

  @Roles(UserRole.RECEPTIONIST)
  @Patch(':id/no-show')
  noShow(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<Appointment> {
    return this.queueService.markNoShow(user, id);
  }
}

import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import type { AuthUser } from '../auth/auth.types.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import { Roles } from '../auth/decorators/roles.decorator.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import type { Appointment } from '../database/entities/appointment.entity.js';
import { UserRole } from '../database/enums.js';
import { AppointmentsService } from './appointments.service.js';
import { BookAppointmentDto } from './dto/book-appointment.dto.js';

@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('appointments')
export class AppointmentsController {
  constructor(private readonly appointmentsService: AppointmentsService) {}

  @Roles(UserRole.PATIENT, UserRole.RECEPTIONIST)
  @Post()
  book(
    @CurrentUser() user: AuthUser,
    @Body() dto: BookAppointmentDto,
    @Headers('idempotency-key') idempotencyKey?: string,
  ): Promise<Appointment> {
    return this.appointmentsService.bookAppointment(user, dto, idempotencyKey);
  }

  @Roles(UserRole.PATIENT)
  @Get('mine')
  mine(@CurrentUser() user: AuthUser): Promise<Appointment[]> {
    return this.appointmentsService.listMine(user.id);
  }

  @Roles(UserRole.PATIENT, UserRole.RECEPTIONIST)
  @Patch(':id/cancel')
  cancel(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<Appointment> {
    return this.appointmentsService.cancelAppointment(user, id);
  }
}

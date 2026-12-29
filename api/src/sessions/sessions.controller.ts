import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  MessageEvent,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Sse,
  UseGuards,
} from '@nestjs/common';
import { Observable, concatWith, defer, from, map } from 'rxjs';
import type { AuthUser } from '../auth/auth.types.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import { Roles } from '../auth/decorators/roles.decorator.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import type { Appointment } from '../database/entities/appointment.entity.js';
import type { DoctorSession } from '../database/entities/doctor-session.entity.js';
import { UserRole } from '../database/enums.js';
import { CallNextDto } from '../queue/dto/call-next.dto.js';
import { QueueEventsService } from '../queue/queue-events.service.js';
import { QueueService } from '../queue/queue.service.js';
import { CancelSessionDto } from './dto/cancel-session.dto.js';
import { DelaySessionDto } from './dto/delay-session.dto.js';
import { ListSessionsDto } from './dto/list-sessions.dto.js';
import {
  SessionsService,
  type PublicSessionInfo,
  type SessionSummary,
  type SlotAvailability,
  type StaffAppointmentItem,
} from './sessions.service.js';

@Controller('sessions')
export class SessionsController {
  constructor(
    private readonly sessionsService: SessionsService,
    private readonly queueService: QueueService,
    private readonly queueEvents: QueueEventsService,
  ) {}

  @UseGuards(JwtAuthGuard)
  @Get()
  listSessions(@Query() query: ListSessionsDto): Promise<SessionSummary[]> {
    return this.sessionsService.listSessions(query);
  }

  @UseGuards(JwtAuthGuard)
  @Get(':id/slots')
  getSessionSlots(@Param('id', ParseUUIDPipe) id: string): Promise<{
    sessionId: string;
    status: string;
    delayMinutes: number;
    slots: SlotAvailability[];
  }> {
    return this.sessionsService.getSessionSlots(id);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.RECEPTIONIST, UserRole.DOCTOR)
  @Get(':id/appointments')
  getSessionAppointments(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<StaffAppointmentItem[]> {
    return this.sessionsService.getSessionAppointments(user, id);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.DOCTOR)
  @HttpCode(HttpStatus.OK)
  @Post(':id/call-next')
  callNext(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CallNextDto,
  ): Promise<{
    sessionId: string;
    completedAppointmentId: string | null;
    currentAppointment: Appointment | null;
  }> {
    return this.queueService.callNext(user, id, dto);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.DOCTOR)
  @HttpCode(HttpStatus.OK)
  @Post(':id/complete')
  complete(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<{ sessionId: string; completedAppointmentId: string | null }> {
    return this.queueService.completeCurrent(user, id);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.RECEPTIONIST, UserRole.DOCTOR)
  @Patch(':id/delay')
  delay(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: DelaySessionDto,
  ): Promise<DoctorSession> {
    return this.sessionsService.delaySession(user, id, dto);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.RECEPTIONIST, UserRole.DOCTOR)
  @Patch(':id/cancel')
  cancel(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CancelSessionDto,
  ): Promise<DoctorSession> {
    return this.sessionsService.cancelSession(user, id, dto);
  }

  @Get(':id/info')
  getPublicSessionInfo(
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<PublicSessionInfo> {
    return this.sessionsService.getPublicSessionInfo(id);
  }

  @Sse(':id/stream')
  stream(@Param('id', ParseUUIDPipe) id: string): Observable<MessageEvent> {
    const initial$ = defer(() =>
      from(this.queueService.getPublicQueueState(id)),
    ).pipe(map((state): MessageEvent => ({ data: state })));

    return initial$.pipe(concatWith(this.queueEvents.streamSession(id)));
  }
}

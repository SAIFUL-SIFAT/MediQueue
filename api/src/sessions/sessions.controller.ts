import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Query,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { ListSessionsDto } from './dto/list-sessions.dto.js';
import {
  SessionsService,
  type SessionSummary,
  type SlotAvailability,
} from './sessions.service.js';

@UseGuards(JwtAuthGuard)
@Controller('sessions')
export class SessionsController {
  constructor(private readonly sessionsService: SessionsService) {}

  @Get()
  listSessions(@Query() query: ListSessionsDto): Promise<SessionSummary[]> {
    return this.sessionsService.listSessions(query);
  }

  @Get(':id/slots')
  getSessionSlots(@Param('id', ParseUUIDPipe) id: string): Promise<{
    sessionId: string;
    status: string;
    delayMinutes: number;
    slots: SlotAvailability[];
  }> {
    return this.sessionsService.getSessionSlots(id);
  }
}

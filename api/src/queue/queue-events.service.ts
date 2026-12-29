import { Injectable, MessageEvent } from '@nestjs/common';
import { Observable, Subject, filter, map } from 'rxjs';
import type { SessionStatus } from '../database/enums.js';

export interface PublicQueueState {
  sessionId: string;
  status: SessionStatus;
  delayMinutes: number;
  currentSerial: number | null;
  checkedInSerials: number[];
}

@Injectable()
export class QueueEventsService {
  private readonly updates$ = new Subject<PublicQueueState>();

  emit(state: PublicQueueState): void {
    this.updates$.next(state);
  }

  streamSession(sessionId: string): Observable<MessageEvent> {
    return this.updates$.asObservable().pipe(
      filter((state) => state.sessionId === sessionId),
      map((state): MessageEvent => ({ data: state })),
    );
  }
}

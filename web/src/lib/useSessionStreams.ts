"use client";

import { useEffect, useRef, useState } from "react";
import { PUBLIC_API_URL } from "./api";
import type { PublicQueueState } from "./types";

export interface SessionStreamResult {
  queueState: PublicQueueState | null;
  connected: boolean;
}

export function useSessionStream(
  sessionId: string | null,
  onUpdate: (sessionId: string) => void,
): SessionStreamResult {
  const onUpdateRef = useRef(onUpdate);
  useEffect(() => {
    onUpdateRef.current = onUpdate;
  }, [onUpdate]);

  const [queueState, setQueueState] = useState<PublicQueueState | null>(null);
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    if (!sessionId) {
      return;
    }

    const source = new EventSource(
      `${PUBLIC_API_URL}/sessions/${sessionId}/stream`,
    );
    let seenInitial = false;

    source.onopen = () => {
      setConnected(true);
    };

    source.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data) as PublicQueueState;
        setQueueState(data);
        setConnected(true);
      } catch {
        // ignore malformed payload
      }
      if (!seenInitial) {
        seenInitial = true;
        return;
      }
      onUpdateRef.current(sessionId);
    };

    source.onerror = () => {
      setConnected(false);
    };

    return () => {
      source.close();
    };
  }, [sessionId]);

  return {
    queueState:
      sessionId && queueState?.sessionId === sessionId ? queueState : null,
    connected: Boolean(sessionId && connected),
  };
}

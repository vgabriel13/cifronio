import type { RealtimeChannel } from "@supabase/supabase-js";
import {
  getSupabaseBrowserClient,
  isSupabaseBrowserConfigured,
} from "@/lib/supabase/client";
import type {
  SessionEventMap,
  SessionEventName,
  SessionParticipant,
} from "./types";
import { normalizeSessionCode } from "./sessionReducer";

export type SessionTransportMode = "supabase" | "local";

export interface SessionTransportCallbacks {
  onStatusChange: (connected: boolean, error?: string | null) => void;
  onPresenceChange: (participants: SessionParticipant[]) => void;
  onEvent: <E extends SessionEventName>(
    event: E,
    payload: SessionEventMap[E]
  ) => void;
}

export interface SessionTransport {
  readonly mode: SessionTransportMode;
  connect: (
    participant: SessionParticipant,
    callbacks: SessionTransportCallbacks
  ) => Promise<void>;
  updatePresence: (participant: SessionParticipant) => Promise<void>;
  send: <E extends SessionEventName>(
    event: E,
    payload: SessionEventMap[E]
  ) => Promise<void>;
  disconnect: () => Promise<void>;
}

const BROADCAST_EVENTS: SessionEventName[] = [
  "state:request",
  "state:snapshot",
  "song:change",
  "key:change",
  "beat:sync",
  "queue:update",
  "suggestion:new",
  "suggestion:accept",
];

class SupabaseRealtimeTransport implements SessionTransport {
  readonly mode: SessionTransportMode = "supabase";
  private channel: RealtimeChannel | null = null;
  private readonly code: string;
  private closedByUser = false;

  constructor(code: string) {
    this.code = normalizeSessionCode(code);
  }

  async connect(
    participant: SessionParticipant,
    callbacks: SessionTransportCallbacks
  ): Promise<void> {
    this.closedByUser = false;
    const client = getSupabaseBrowserClient();
    if (!client) {
      callbacks.onStatusChange(
        false,
        "Não foi possível inicializar a conexão em tempo real."
      );
      return;
    }

    const channel = client.channel(`cifronio:session:${this.code}`, {
      config: {
        broadcast: { self: false, ack: false },
        presence: { key: participant.clientId },
      },
    });

    const emitPresence = () => {
      const state = channel.presenceState<SessionParticipant>();
      const list: SessionParticipant[] = [];
      for (const metas of Object.values(state)) {
        if (Array.isArray(metas) && metas.length > 0) {
          const latest = metas[metas.length - 1] as unknown as SessionParticipant;
          if (latest?.clientId) list.push(latest);
        }
      }
      list.sort((a, b) => {
        if (a.role !== b.role) return a.role === "host" ? -1 : 1;
        return a.joinedAt - b.joinedAt;
      });
      callbacks.onPresenceChange(list);
    };

    channel.on("presence", { event: "sync" }, emitPresence);
    channel.on("presence", { event: "join" }, emitPresence);
    channel.on("presence", { event: "leave" }, emitPresence);

    for (const eventName of BROADCAST_EVENTS) {
      channel.on("broadcast", { event: eventName }, ({ payload }) => {
        callbacks.onEvent(
          eventName,
          payload as SessionEventMap[typeof eventName]
        );
      });
    }

    this.channel = channel;

    await new Promise<void>((resolve) => {
      channel.subscribe(async (status) => {
        if (this.closedByUser) {
          resolve();
          return;
        }
        if (status === "SUBSCRIBED") {
          callbacks.onStatusChange(true, null);
          try {
            await channel.track(participant);
          } catch {
            // Presence track best effort
          }
          resolve();
        } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
          callbacks.onStatusChange(
            false,
            "Não foi possível conectar ao servidor em tempo real. Verifique sua conexão e tente novamente."
          );
          resolve();
        } else if (status === "CLOSED") {
          callbacks.onStatusChange(false, null);
          resolve();
        }
      });
    });
  }

  async updatePresence(participant: SessionParticipant): Promise<void> {
    if (!this.channel) return;
    try {
      await this.channel.track(participant);
    } catch {
      // Ignore transient track failures
    }
  }

  async send<E extends SessionEventName>(
    event: E,
    payload: SessionEventMap[E]
  ): Promise<void> {
    if (!this.channel) return;
    try {
      await this.channel.send({
        type: "broadcast",
        event,
        payload,
      });
    } catch {
      // Ignore transient broadcast failures
    }
  }

  async disconnect(): Promise<void> {
    this.closedByUser = true;
    const channel = this.channel;
    this.channel = null;
    if (!channel) return;
    try {
      await channel.untrack();
    } catch {
      // Ignore
    }
    const client = getSupabaseBrowserClient();
    if (client) {
      try {
        await client.removeChannel(channel);
      } catch {
        // Ignore
      }
    }
  }
}

interface LocalWireMessage {
  kind: "event" | "presence:upsert" | "presence:leave" | "presence:ping";
  senderId: string;
  event?: SessionEventName;
  payload?: unknown;
  participant?: SessionParticipant;
}

/**
 * Fallback transport using browser BroadcastChannel so live sessions can be
 * tested seamlessly across multiple local tabs even without Supabase env vars.
 */
class LocalBroadcastTransport implements SessionTransport {
  readonly mode: SessionTransportMode = "local";
  private channel: BroadcastChannel | null = null;
  private readonly code: string;
  private selfParticipant: SessionParticipant | null = null;
  private peers = new Map<string, SessionParticipant>();
  private callbacks: SessionTransportCallbacks | null = null;

  constructor(code: string) {
    this.code = normalizeSessionCode(code);
  }

  private emitPeers() {
    if (!this.callbacks) return;
    const list = Array.from(this.peers.values());
    if (this.selfParticipant) {
      const hasSelf = list.some((p) => p.clientId === this.selfParticipant!.clientId);
      if (!hasSelf) list.push(this.selfParticipant);
    }
    list.sort((a, b) => {
      if (a.role !== b.role) return a.role === "host" ? -1 : 1;
      return a.joinedAt - b.joinedAt;
    });
    this.callbacks.onPresenceChange(list);
  }

  async connect(
    participant: SessionParticipant,
    callbacks: SessionTransportCallbacks
  ): Promise<void> {
    this.selfParticipant = participant;
    this.callbacks = callbacks;
    this.peers.clear();
    this.peers.set(participant.clientId, participant);

    if (typeof BroadcastChannel === "undefined") {
      callbacks.onStatusChange(true);
      this.emitPeers();
      return;
    }

    const ch = new BroadcastChannel(`cifronio:session:${this.code}`);
    this.channel = ch;

    ch.onmessage = (e: MessageEvent<LocalWireMessage>) => {
      const msg = e.data;
      if (!msg || msg.senderId === this.selfParticipant?.clientId) return;

      if (msg.kind === "presence:ping") {
        if (this.selfParticipant) {
          ch.postMessage({
            kind: "presence:upsert",
            senderId: this.selfParticipant.clientId,
            participant: this.selfParticipant,
          } satisfies LocalWireMessage);
        }
        return;
      }

      if (msg.kind === "presence:upsert" && msg.participant) {
        this.peers.set(msg.participant.clientId, msg.participant);
        this.emitPeers();
        return;
      }

      if (msg.kind === "presence:leave") {
        this.peers.delete(msg.senderId);
        this.emitPeers();
        return;
      }

      if (msg.kind === "event" && msg.event) {
        callbacks.onEvent(
          msg.event,
          msg.payload as SessionEventMap[typeof msg.event]
        );
      }
    };

    callbacks.onStatusChange(true);
    this.emitPeers();

    ch.postMessage({
      kind: "presence:upsert",
      senderId: participant.clientId,
      participant,
    } satisfies LocalWireMessage);
    ch.postMessage({
      kind: "presence:ping",
      senderId: participant.clientId,
    } satisfies LocalWireMessage);
  }

  async updatePresence(participant: SessionParticipant): Promise<void> {
    this.selfParticipant = participant;
    this.peers.set(participant.clientId, participant);
    this.emitPeers();
    this.channel?.postMessage({
      kind: "presence:upsert",
      senderId: participant.clientId,
      participant,
    } satisfies LocalWireMessage);
  }

  async send<E extends SessionEventName>(
    event: E,
    payload: SessionEventMap[E]
  ): Promise<void> {
    if (!this.channel || !this.selfParticipant) return;
    this.channel.postMessage({
      kind: "event",
      senderId: this.selfParticipant.clientId,
      event,
      payload,
    } satisfies LocalWireMessage);
  }

  async disconnect(): Promise<void> {
    if (this.channel && this.selfParticipant) {
      try {
        this.channel.postMessage({
          kind: "presence:leave",
          senderId: this.selfParticipant.clientId,
        } satisfies LocalWireMessage);
      } catch {
        // Ignore
      }
    }
    this.channel?.close();
    this.channel = null;
    this.peers.clear();
  }
}

export function createSessionTransport(code: string): SessionTransport {
  if (isSupabaseBrowserConfigured()) {
    return new SupabaseRealtimeTransport(code);
  }
  return new LocalBroadcastTransport(code);
}

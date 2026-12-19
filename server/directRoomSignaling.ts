import crypto from 'crypto';
import { WebSocket, WebSocketServer } from 'ws';
import type { RoomChatMessage, RoomPeer, RoomSnapshot } from '../src/types.ts';

interface PeerConnectionEntry {
  peer: RoomPeer;
  ws: WebSocket;
}

interface DirectRoom {
  roomId: string;
  hostLiveOnYouTube: boolean;
  peers: Map<string, PeerConnectionEntry>;
  messages: RoomChatMessage[];
}

const rooms = new Map<string, DirectRoom>();

function sanitizeRoomId(raw: unknown): string {
  const cleaned = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-_]/g, '')
    .slice(0, 40);
  return cleaned || '';
}

function sanitizeName(raw: unknown, fallback: string): string {
  const cleaned = String(raw || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 40);
  return cleaned || fallback;
}

function getOrCreateRoom(roomId: string): DirectRoom {
  let room = rooms.get(roomId);
  if (!room) {
    room = {
      roomId,
      hostLiveOnYouTube: false,
      peers: new Map(),
      messages: [],
    };
    rooms.set(roomId, room);
  }
  return room;
}

function buildSnapshot(room: DirectRoom): RoomSnapshot {
  const peers = Array.from(room.peers.values()).map((entry) => ({ ...entry.peer }));
  const hostPresent = peers.some((p) => p.role === 'host');
  return {
    roomId: room.roomId,
    hostPresent,
    hostLiveOnYouTube: hostPresent && room.hostLiveOnYouTube,
    peers,
    messages: room.messages.slice(-50),
  };
}

function sendJson(ws: WebSocket, payload: unknown) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function broadcastRoom(room: DirectRoom, payload: unknown, excludePeerId?: string) {
  const data = JSON.stringify(payload);
  for (const [id, entry] of room.peers.entries()) {
    if (excludePeerId && id === excludePeerId) continue;
    if (entry.ws.readyState === WebSocket.OPEN) {
      entry.ws.send(data);
    }
  }
}

function removePeerFromRoom(roomId: string, peerId: string) {
  const room = rooms.get(roomId);
  if (!room) return;
  const entry = room.peers.get(peerId);
  if (!entry) return;

  const wasHost = entry.peer.role === 'host';
  room.peers.delete(peerId);

  if (wasHost) {
    room.hostLiveOnYouTube = false;
  }

  broadcastRoom(room, {
    type: 'peer:left',
    peerId,
    snapshot: buildSnapshot(room),
  });

  if (room.peers.size === 0) {
    rooms.delete(roomId);
  }
}

export function getDirectRoomInfo(roomIdRaw: string): RoomSnapshot {
  const roomId = sanitizeRoomId(roomIdRaw);
  if (!roomId) {
    return {
      roomId: '',
      hostPresent: false,
      hostLiveOnYouTube: false,
      peers: [],
      messages: [],
    };
  }
  const room = rooms.get(roomId);
  if (!room) {
    return {
      roomId,
      hostPresent: false,
      hostLiveOnYouTube: false,
      peers: [],
      messages: [],
    };
  }
  return buildSnapshot(room);
}

export function createDirectRoomWebSocketServer(): WebSocketServer {
  const wss = new WebSocketServer({ noServer: true });

  wss.on('connection', (ws) => {
    let activeRoomId = '';
    let activePeerId = '';

    ws.on('message', (raw, isBinary) => {
      if (isBinary) return;

      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(raw.toString('utf8')) as Record<string, unknown>;
      } catch {
        return;
      }

      const type = String(msg.type || '');

      if (type === 'join') {
        const roomId = sanitizeRoomId(msg.roomId);
        if (!roomId) {
          sendJson(ws, { type: 'error', error: 'Invalid room ID.' });
          return;
        }

        // Remove previous membership on same socket if re-joining
        if (activeRoomId && activePeerId) {
          removePeerFromRoom(activeRoomId, activePeerId);
        }

        const room = getOrCreateRoom(roomId);
        const role: 'host' | 'participant' = msg.role === 'host' ? 'host' : 'participant';
        const requestedId = sanitizeRoomId(msg.peerId);
        const peerId = requestedId || `${role === 'host' ? 'h' : 'p'}-${crypto.randomBytes(4).toString('hex')}`;

        // Idempotency: replace stale connection with same peerId if reconnecting
        if (room.peers.has(peerId)) {
          const prev = room.peers.get(peerId)!;
          if (prev.ws !== ws) {
            try {
              prev.ws.close();
            } catch {
              // ignore
            }
          }
          room.peers.delete(peerId);
        }

        // Limit room size reasonably to prevent browser WebRTC mesh overload
        if (role === 'participant' && room.peers.size >= 16) {
          sendJson(ws, {
            type: 'error',
            error: 'Room is currently full (max 16 live video participants).',
          });
          return;
        }

        const peer: RoomPeer = {
          id: peerId,
          name: sanitizeName(msg.name, role === 'host' ? 'Studio Host' : 'Participant'),
          role,
          micOn: Boolean(msg.micOn),
          camOn: Boolean(msg.camOn),
          handRaised: false,
          joinedAt: Date.now(),
        };

        activeRoomId = roomId;
        activePeerId = peerId;
        room.peers.set(peerId, { peer, ws });

        const snapshot = buildSnapshot(room);
        sendJson(ws, {
          type: 'room:joined',
          peerId,
          peer,
          snapshot,
        });

        broadcastRoom(
          room,
          {
            type: 'peer:joined',
            peer,
            snapshot,
          },
          peerId
        );
        return;
      }

      if (!activeRoomId || !activePeerId) return;
      const room = rooms.get(activeRoomId);
      if (!room) return;
      const selfEntry = room.peers.get(activePeerId);
      if (!selfEntry) return;

      if (type === 'peer:update') {
        if (typeof msg.micOn === 'boolean') selfEntry.peer.micOn = msg.micOn;
        if (typeof msg.camOn === 'boolean') selfEntry.peer.camOn = msg.camOn;
        if (typeof msg.handRaised === 'boolean') selfEntry.peer.handRaised = msg.handRaised;
        if (typeof msg.name === 'string') {
          selfEntry.peer.name = sanitizeName(msg.name, selfEntry.peer.name);
        }
        broadcastRoom(room, {
          type: 'peer:updated',
          peer: { ...selfEntry.peer },
          snapshot: buildSnapshot(room),
        });
        return;
      }

      if (type === 'host:live-status' && selfEntry.peer.role === 'host') {
        room.hostLiveOnYouTube = Boolean(msg.live);
        broadcastRoom(room, {
          type: 'room:state',
          snapshot: buildSnapshot(room),
        });
        return;
      }

      if (type === 'host:mute-peer' && selfEntry.peer.role === 'host') {
        const targetId = String(msg.targetPeerId || '');
        const target = room.peers.get(targetId);
        if (target) {
          target.peer.micOn = false;
          sendJson(target.ws, { type: 'host:force-mute' });
          broadcastRoom(room, {
            type: 'peer:updated',
            peer: { ...target.peer },
            snapshot: buildSnapshot(room),
          });
        }
        return;
      }

      if (type === 'host:mute-all' && selfEntry.peer.role === 'host') {
        for (const [id, entry] of room.peers.entries()) {
          if (id === activePeerId || entry.peer.role === 'host') continue;
          entry.peer.micOn = false;
          sendJson(entry.ws, { type: 'host:force-mute' });
        }
        broadcastRoom(room, {
          type: 'room:state',
          snapshot: buildSnapshot(room),
        });
        return;
      }

      if (type === 'host:remove-peer' && selfEntry.peer.role === 'host') {
        const targetId = String(msg.targetPeerId || '');
        const target = room.peers.get(targetId);
        if (target && target.peer.role !== 'host') {
          sendJson(target.ws, {
            type: 'host:removed',
            reason: 'The host removed you from the live room.',
          });
          removePeerFromRoom(activeRoomId, targetId);
          try {
            target.ws.close();
          } catch {
            // ignore
          }
        }
        return;
      }

      if (type === 'chat:send') {
        const text = String(msg.text || '').trim().slice(0, 400);
        if (!text) return;
        const chatMsg: RoomChatMessage = {
          id: crypto.randomBytes(4).toString('hex'),
          peerId: selfEntry.peer.id,
          name: selfEntry.peer.name,
          role: selfEntry.peer.role,
          text,
          sentAt: Date.now(),
        };
        room.messages.push(chatMsg);
        if (room.messages.length > 60) room.messages.shift();
        broadcastRoom(room, { type: 'chat:message', message: chatMsg });
        return;
      }

      if (type === 'signal') {
        const targetId = String(msg.targetPeerId || '');
        const target = room.peers.get(targetId);
        if (!target) return;
        sendJson(target.ws, {
          type: 'signal',
          fromPeerId: activePeerId,
          fromPeer: { ...selfEntry.peer },
          signal: msg.signal,
        });
        return;
      }

      if (type === 'leave') {
        removePeerFromRoom(activeRoomId, activePeerId);
        activeRoomId = '';
        activePeerId = '';
      }
    });

    ws.on('close', () => {
      if (activeRoomId && activePeerId) {
        removePeerFromRoom(activeRoomId, activePeerId);
        activeRoomId = '';
        activePeerId = '';
      }
    });
  });

  return wss;
}

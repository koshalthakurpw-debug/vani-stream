export type StreamState = 'idle' | 'connecting' | 'live' | 'stopped' | 'error';

export type BroadcastQuality = '720p30' | '1080p30';

export type DirectBroadcastLayout = 'host-only' | 'pip' | 'grid';

export type AppMode = 'zoom' | 'direct';

export interface VideoCropConfig {
  topPct: number;
  bottomPct: number;
  leftPct: number;
  rightPct: number;
  mirrorHorizontal: boolean;
}

export interface RtmpTargetConfig {
  label: string;
  rtmpUrl: string;
  streamKey: string;
}

export interface ZoomLiveStatus {
  streamId: string;
  state: StreamState;
  zoomId: string;
  quality: BroadcastQuality;
  targetCount: number;
  targetLabels: string[];
  startedAt: number | null;
  elapsedSec: number;
  fps: number;
  bitrate: string;
  speed: string;
  lastError?: string;
  logs: string[];
}

export interface RoomPeer {
  id: string;
  name: string;
  role: 'host' | 'participant';
  micOn: boolean;
  camOn: boolean;
  handRaised: boolean;
  joinedAt: number;
}

export interface RoomChatMessage {
  id: string;
  peerId: string;
  name: string;
  role: 'host' | 'participant';
  text: string;
  sentAt: number;
}

export interface RoomSnapshot {
  roomId: string;
  hostPresent: boolean;
  hostLiveOnYouTube: boolean;
  peers: RoomPeer[];
  messages: RoomChatMessage[];
}

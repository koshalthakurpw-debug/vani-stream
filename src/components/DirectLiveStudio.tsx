import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  CameraOff,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  FlipHorizontal2,
  Hand,
  Link2,
  MessageSquare,
  Mic,
  MicOff,
  Pin,
  Plus,
  Radio,
  RefreshCw,
  Send,
  Square,
  Terminal,
  Trash2,
  UserMinus,
  Users,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type {
  BroadcastQuality,
  DirectBroadcastLayout,
  RoomChatMessage,
  RoomPeer,
  RoomSnapshot,
  RtmpTargetConfig,
  ZoomLiveStatus,
} from '../types';
import { RTC_CONFIG, buildWsUrl, generateRoomId } from '../utils/rtcConfig';

const ROOM_STORAGE_KEY = 'vanistream_direct_room_v1';
const HOST_NAME_STORAGE_KEY = 'vanistream_direct_host_name_v1';

interface ChannelDraft {
  id: string;
  label: string;
  preset: 'primary' | 'backup' | 'custom';
  customUrl: string;
  streamKey: string;
  showKey: boolean;
}

function createInitialChannels(): ChannelDraft[] {
  return [
    {
      id: 'ch-1',
      label: 'YouTube Channel 1',
      preset: 'primary',
      customUrl: 'rtmps://a.rtmps.youtube.com:443/live2',
      streamKey: '',
      showKey: false,
    },
    {
      id: 'ch-2',
      label: 'YouTube Channel 2',
      preset: 'primary',
      customUrl: 'rtmps://a.rtmps.youtube.com:443/live2',
      streamKey: '',
      showKey: false,
    },
  ];
}

function RemotePeerTile({
  peer,
  stream,
  pinned,
  hearLocally,
  onTogglePin,
  onMute,
  onRemove,
  videoRefSetter,
}: {
  peer: RoomPeer;
  stream: MediaStream | undefined;
  pinned: boolean;
  hearLocally: boolean;
  onTogglePin: () => void;
  onMute: () => void;
  onRemove: () => void;
  videoRefSetter: (peerId: string, el: HTMLVideoElement | null) => void;
}) {
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const localAudioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    if (localVideoRef.current && stream) {
      if (localVideoRef.current.srcObject !== stream) {
        localVideoRef.current.srcObject = stream;
      }
      void localVideoRef.current.play().catch(() => {});
    }
    if (localAudioRef.current && stream) {
      if (localAudioRef.current.srcObject !== stream) {
        localAudioRef.current.srcObject = stream;
      }
      localAudioRef.current.muted = !hearLocally;
      void localAudioRef.current.play().catch(() => {});
    }
  }, [stream, hearLocally]);

  return (
    <div className="bg-slate-50 border border-slate-200 rounded-lg p-2.5 flex items-center gap-3">
      <div className="relative w-20 h-12 rounded-md bg-slate-900 overflow-hidden shrink-0 flex items-center justify-center">
        <video
          ref={(el) => {
            localVideoRef.current = el;
            videoRefSetter(peer.id, el);
          }}
          muted
          autoPlay
          playsInline
          className={`w-full h-full object-cover ${peer.camOn && stream ? 'block' : 'hidden'}`}
        />
        <audio ref={localAudioRef} autoPlay playsInline muted={!hearLocally} />
        {(!peer.camOn || !stream) && (
          <span className="text-xs font-bold text-slate-200">
            {peer.name.slice(0, 2).toUpperCase()}
          </span>
        )}
        {peer.handRaised && (
          <span
            className="absolute top-1 left-1 w-4 h-4 rounded-full bg-amber-400 text-slate-950 flex items-center justify-center"
            title="Hand raised"
          >
            <Hand className="w-2.5 h-2.5" />
          </span>
        )}
      </div>

      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <span className="text-xs font-semibold text-slate-900 truncate">{peer.name}</span>
          {pinned && (
            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800">
              Pinned
            </span>
          )}
        </div>
        <div className="text-[11px] text-slate-500 flex items-center gap-2 mt-0.5">
          <span className={peer.micOn ? 'text-emerald-700' : 'text-slate-400'}>
            {peer.micOn ? 'Mic ON' : 'Muted'}
          </span>
          <span>·</span>
          <span>{peer.camOn ? 'Cam ON' : 'Cam OFF'}</span>
        </div>
      </div>

      <div className="flex items-center gap-1 shrink-0">
        <button
          type="button"
          onClick={onTogglePin}
          title={pinned ? 'Unpin from output' : 'Pin to YouTube PiP'}
          className={`p-1.5 rounded-md border transition-colors cursor-pointer ${
            pinned
              ? 'border-emerald-300 bg-emerald-50 text-emerald-700'
              : 'border-slate-200 bg-white text-slate-500 hover:text-slate-900'
          }`}
        >
          <Pin className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={onMute}
          title="Mute participant"
          className="p-1.5 rounded-md border border-slate-200 bg-white text-slate-500 hover:text-amber-700 hover:border-amber-300 transition-colors cursor-pointer"
        >
          <MicOff className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={onRemove}
          title="Remove participant"
          className="p-1.5 rounded-md border border-slate-200 bg-white text-slate-500 hover:text-red-700 hover:border-red-300 transition-colors cursor-pointer"
        >
          <UserMinus className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}

export function DirectLiveStudio() {
  const hostVideoRef = useRef<HTMLVideoElement | null>(null);
  const outputCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const meterCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const remoteVideoRefs = useRef<Map<string, HTMLVideoElement>>(new Map());

  const hostStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const mixDestRef = useRef<MediaStreamAudioDestinationNode | null>(null);
  const hostMicGainRef = useRef<GainNode | null>(null);
  const hostMicSrcRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const remoteAudioNodesRef = useRef<
    Map<string, { src: MediaStreamAudioSourceNode; gain: GainNode }>
  >(new Map());
  const analyserRef = useRef<AnalyserNode | null>(null);
  const meterRafRef = useRef<number | null>(null);
  const drawIntervalRef = useRef<number | null>(null);

  const liveWsRef = useRef<WebSocket | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);

  // Room / WebRTC signaling refs
  const roomWsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const peerConnectionsRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const remoteStreamsRef = useRef<Map<string, MediaStream>>(new Map());
  const selfPeerIdRef = useRef<string>('');
  const intentionallyUnmountedRef = useRef(false);

  const isEmbeddedIframe =
    typeof window !== 'undefined' &&
    (() => {
      try {
        return window.self !== window.top;
      } catch {
        return true;
      }
    })();

  const [hostName, setHostName] = useState<string>(() => {
    try {
      return localStorage.getItem(HOST_NAME_STORAGE_KEY) || 'Studio Host';
    } catch {
      return 'Studio Host';
    }
  });

  const [roomId, setRoomId] = useState<string>(() => {
    try {
      const saved = localStorage.getItem(ROOM_STORAGE_KEY);
      if (saved && /^[a-z0-9-_]{4,40}$/i.test(saved)) return saved;
      const fresh = generateRoomId();
      localStorage.setItem(ROOM_STORAGE_KEY, fresh);
      return fresh;
    } catch {
      return generateRoomId();
    }
  });

  // Device lists
  const [videoDevices, setVideoDevices] = useState<MediaDeviceInfo[]>([]);
  const [audioDevices, setAudioDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedVideoId, setSelectedVideoId] = useState('');
  const [selectedAudioId, setSelectedAudioId] = useState('');
  const [detectedObs, setDetectedObs] = useState(false);

  // Local media state
  const [isCameraActive, setIsCameraActive] = useState(false);
  const [camOn, setCamOn] = useState(true);
  const [micOn, setMicOn] = useState(true);
  const [mirrorVideo, setMirrorVideo] = useState(false);
  const [mediaError, setMediaError] = useState('');
  const [mediaNotice, setMediaNotice] = useState('');
  const [activeVideoLabel, setActiveVideoLabel] = useState('');
  const [captureResolution, setCaptureResolution] = useState('');

  // Studio broadcast layout & audio mixing
  const [quality, setQuality] = useState<BroadcastQuality>('720p30');
  const [layout, setLayout] = useState<DirectBroadcastLayout>('host-only');
  const [streamParticipantsAudio, setStreamParticipantsAudio] = useState(true);
  const [hearParticipantsLocally, setHearParticipantsLocally] = useState(true);
  const [pinnedPeerId, setPinnedPeerId] = useState<string>('');

  // Room state
  const [roomConnected, setRoomConnected] = useState(false);
  const [peers, setPeers] = useState<RoomPeer[]>([]);
  const [remoteStreamsVersion, setRemoteStreamsVersion] = useState(0);
  const [messages, setMessages] = useState<RoomChatMessage[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [copiedLink, setCopiedLink] = useState(false);
  const [sideTab, setSideTab] = useState<'participants' | 'chat'>('participants');

  // Multi-channel YouTube state
  const [channels, setChannels] = useState<ChannelDraft[]>(() => createInitialChannels());
  const [liveStatus, setLiveStatus] = useState<ZoomLiveStatus | null>(null);
  const [streamError, setStreamError] = useState('');
  const [showLogs, setShowLogs] = useState(false);

  // Refs for reading fresh state inside draw loop & WS handlers
  const layoutRef = useRef(layout);
  const mirrorRef = useRef(mirrorVideo);
  const camOnRef = useRef(camOn);
  const micOnRef = useRef(micOn);
  const hostNameRef = useRef(hostName);
  const pinnedPeerIdRef = useRef(pinnedPeerId);
  const peersRef = useRef(peers);
  const streamParticipantsAudioRef = useRef(streamParticipantsAudio);
  const roomIdRef = useRef(roomId);

  useEffect(() => {
    layoutRef.current = layout;
  }, [layout]);
  useEffect(() => {
    mirrorRef.current = mirrorVideo;
  }, [mirrorVideo]);
  useEffect(() => {
    camOnRef.current = camOn;
  }, [camOn]);
  useEffect(() => {
    micOnRef.current = micOn;
    if (hostMicGainRef.current) {
      hostMicGainRef.current.gain.value = micOn ? 1 : 0;
    }
  }, [micOn]);
  useEffect(() => {
    hostNameRef.current = hostName;
    try {
      localStorage.setItem(HOST_NAME_STORAGE_KEY, hostName);
    } catch {
      // ignore
    }
  }, [hostName]);
  useEffect(() => {
    pinnedPeerIdRef.current = pinnedPeerId;
  }, [pinnedPeerId]);
  useEffect(() => {
    peersRef.current = peers;
  }, [peers]);
  useEffect(() => {
    streamParticipantsAudioRef.current = streamParticipantsAudio;
    for (const node of remoteAudioNodesRef.current.values()) {
      node.gain.gain.value = streamParticipantsAudio ? 1 : 0;
    }
  }, [streamParticipantsAudio]);
  useEffect(() => {
    roomIdRef.current = roomId;
    try {
      localStorage.setItem(ROOM_STORAGE_KEY, roomId);
    } catch {
      // ignore
    }
  }, [roomId]);

  const participants = peers.filter((p) => p.role === 'participant');
  const isPrivatePreviewHost =
    typeof window !== 'undefined' &&
    /^ais-(dev|pre)-/i.test(window.location.hostname);

  const shareableJoinUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/?join=${encodeURIComponent(roomId)}`
      : `/?join=${encodeURIComponent(roomId)}`;
  const standaloneDirectUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/?mode=direct`
      : '/?mode=direct';

  const isStreaming =
    liveStatus?.state === 'live' || liveStatus?.state === 'connecting';

  const isUsableDeviceId = (id?: string) =>
    Boolean(id && id !== 'default' && id !== 'communications');

  const enumerateMediaDevices = async (autoPickObs = false): Promise<{
    cams: MediaDeviceInfo[];
    mics: MediaDeviceInfo[];
    obsCam: MediaDeviceInfo | undefined;
  }> => {
    if (!navigator.mediaDevices?.enumerateDevices) {
      return { cams: [], mics: [], obsCam: undefined };
    }
    try {
      const list = await navigator.mediaDevices.enumerateDevices();
      const cams = list.filter((d) => d.kind === 'videoinput');
      const mics = list.filter((d) => d.kind === 'audioinput');
      setVideoDevices(cams);
      setAudioDevices(mics);

      const obsCam = cams.find((c) => /obs|virtual/i.test(c.label));
      setDetectedObs(Boolean(obsCam));

      if (autoPickObs) {
        if (obsCam && isUsableDeviceId(obsCam.deviceId)) {
          setSelectedVideoId(obsCam.deviceId);
        } else {
          const validCam = cams.find((c) => isUsableDeviceId(c.deviceId));
          if (validCam && !selectedVideoId) {
            setSelectedVideoId(validCam.deviceId);
          }
        }
        const validMic = mics.find((m) => isUsableDeviceId(m.deviceId));
        if (validMic && !selectedAudioId) {
          setSelectedAudioId(validMic.deviceId);
        }
      }
      return { cams, mics, obsCam };
    } catch {
      return { cams: [], mics: [], obsCam: undefined };
    }
  };

  useEffect(() => {
    void enumerateMediaDevices(true);
    const handler = () => {
      void enumerateMediaDevices(false);
    };
    navigator.mediaDevices?.addEventListener?.('devicechange', handler);
    return () => {
      navigator.mediaDevices?.removeEventListener?.('devicechange', handler);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const ensureAudioMixer = () => {
    if (audioCtxRef.current && mixDestRef.current && analyserRef.current) {
      if (audioCtxRef.current.state === 'suspended') {
        void audioCtxRef.current.resume().catch(() => {});
      }
      return audioCtxRef.current;
    }

    const ctx = new AudioContext();
    audioCtxRef.current = ctx;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }

    const dest = ctx.createMediaStreamDestination();
    mixDestRef.current = dest;

    // Silent keepalive ensures YouTube RTMPS always gets continuous AAC frames even when muted
    const silentOsc = ctx.createOscillator();
    const silentGain = ctx.createGain();
    silentGain.gain.value = 0.00001;
    silentOsc.connect(silentGain);
    silentGain.connect(dest);
    silentOsc.start();

    const analyser = ctx.createAnalyser();
    analyser.fftSize = 64;
    analyserRef.current = analyser;
    const zeroGain = ctx.createGain();
    zeroGain.gain.value = 0;
    analyser.connect(zeroGain);
    zeroGain.connect(ctx.destination);

    startMeterLoop();
    return ctx;
  };

  const attachRemoteAudioToMixer = (peerId: string, stream: MediaStream) => {
    const audioTracks = stream.getAudioTracks();
    if (audioTracks.length === 0) return;
    const ctx = ensureAudioMixer();
    const dest = mixDestRef.current;
    if (!dest) return;

    const existing = remoteAudioNodesRef.current.get(peerId);
    if (existing) {
      try {
        existing.src.disconnect();
        existing.gain.disconnect();
      } catch {
        // ignore
      }
      remoteAudioNodesRef.current.delete(peerId);
    }

    try {
      const src = ctx.createMediaStreamSource(new MediaStream([audioTracks[0]]));
      const gain = ctx.createGain();
      gain.gain.value = streamParticipantsAudioRef.current ? 1 : 0;
      src.connect(gain);
      gain.connect(dest);
      remoteAudioNodesRef.current.set(peerId, { src, gain });
    } catch {
      // ignore
    }
  };

  const detachRemoteAudioFromMixer = (peerId: string) => {
    const existing = remoteAudioNodesRef.current.get(peerId);
    if (existing) {
      try {
        existing.src.disconnect();
        existing.gain.disconnect();
      } catch {
        // ignore
      }
      remoteAudioNodesRef.current.delete(peerId);
    }
  };

  const stopMeterLoop = () => {
    if (meterRafRef.current) {
      cancelAnimationFrame(meterRafRef.current);
      meterRafRef.current = null;
    }
    const canvas = meterCanvasRef.current;
    if (canvas) {
      const ctx = canvas.getContext('2d');
      ctx?.clearRect(0, 0, canvas.width, canvas.height);
    }
  };

  const startMeterLoop = () => {
    if (meterRafRef.current) cancelAnimationFrame(meterRafRef.current);
    const draw = () => {
      const canvas = meterCanvasRef.current;
      const analyser = analyserRef.current;
      if (!canvas || !analyser) {
        meterRafRef.current = requestAnimationFrame(draw);
        return;
      }
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const bins = new Uint8Array(analyser.frequencyBinCount);
      analyser.getByteFrequencyData(bins);
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      const bars = 16;
      const gap = 2;
      const bw = (canvas.width - gap * (bars - 1)) / bars;
      for (let i = 0; i < bars; i++) {
        const val = bins[i % bins.length] / 255;
        const h = Math.max(2, val * canvas.height);
        ctx.fillStyle = val > 0.78 ? '#DC2626' : '#16A34A';
        ctx.fillRect(i * (bw + gap), canvas.height - h, bw, h);
      }
      meterRafRef.current = requestAnimationFrame(draw);
    };
    meterRafRef.current = requestAnimationFrame(draw);
  };

  // Continuous 30fps studio broadcast compositor canvas
  useEffect(() => {
    const drawCover = (
      ctx: CanvasRenderingContext2D,
      video: HTMLVideoElement,
      dx: number,
      dy: number,
      dw: number,
      dh: number,
      flipX = false
    ) => {
      const vw = video.videoWidth;
      const vh = video.videoHeight;
      if (!vw || !vh) return;
      const srcAspect = vw / vh;
      const dstAspect = dw / dh;
      let sx = 0;
      let sy = 0;
      let sw = vw;
      let sh = vh;
      if (srcAspect > dstAspect) {
        sw = vh * dstAspect;
        sx = (vw - sw) / 2;
      } else {
        sh = vw / dstAspect;
        sy = (vh - sh) / 2;
      }
      ctx.save();
      if (flipX) {
        ctx.translate(dx + dw, dy);
        ctx.scale(-1, 1);
        ctx.drawImage(video, sx, sy, sw, sh, 0, 0, dw, dh);
      } else {
        ctx.drawImage(video, sx, sy, sw, sh, dx, dy, dw, dh);
      }
      ctx.restore();
    };

    const drawContain = (
      ctx: CanvasRenderingContext2D,
      video: HTMLVideoElement,
      dx: number,
      dy: number,
      dw: number,
      dh: number,
      flipX = false
    ) => {
      const vw = video.videoWidth;
      const vh = video.videoHeight;
      if (!vw || !vh) return;
      const scale = Math.min(dw / vw, dh / vh);
      const rw = vw * scale;
      const rh = vh * scale;
      const rx = dx + (dw - rw) / 2;
      const ry = dy + (dh - rh) / 2;
      ctx.save();
      if (flipX) {
        ctx.translate(rx + rw, ry);
        ctx.scale(-1, 1);
        ctx.drawImage(video, 0, 0, vw, vh, 0, 0, rw, rh);
      } else {
        ctx.drawImage(video, 0, 0, vw, vh, rx, ry, rw, rh);
      }
      ctx.restore();
    };

    const drawLabel = (
      ctx: CanvasRenderingContext2D,
      text: string,
      x: number,
      y: number
    ) => {
      ctx.save();
      ctx.font = '600 18px "Plus Jakarta Sans", system-ui, sans-serif';
      const padX = 12;
      const width = ctx.measureText(text).width + padX * 2;
      ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
      ctx.beginPath();
      ctx.roundRect(x, y, width, 30, 6);
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, x + padX, y + 15);
      ctx.restore();
    };

    const renderFrame = () => {
      const canvas = outputCanvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const W = canvas.width;
      const H = canvas.height;
      ctx.fillStyle = '#090D16';
      ctx.fillRect(0, 0, W, H);

      const hostVideo = hostVideoRef.current;
      const hasHostFrame =
        Boolean(hostVideo) &&
        camOnRef.current &&
        (hostVideo?.videoWidth || 0) > 0 &&
        (hostVideo?.videoHeight || 0) > 0;

      const activeLayout = layoutRef.current;
      const remoteParticipants = peersRef.current.filter((p) => p.role === 'participant');

      if (activeLayout === 'grid' && remoteParticipants.length > 0) {
        const tiles: Array<{
          label: string;
          video: HTMLVideoElement | null;
          flipX: boolean;
          showVideo: boolean;
        }> = [
          {
            label: hostNameRef.current || 'Host',
            video: hostVideo,
            flipX: mirrorRef.current,
            showVideo: hasHostFrame,
          },
          ...remoteParticipants.slice(0, 8).map((p) => {
            const vid = remoteVideoRefs.current.get(p.id) || null;
            const ready =
              Boolean(vid) && p.camOn && (vid?.videoWidth || 0) > 0 && (vid?.videoHeight || 0) > 0;
            return { label: p.name, video: vid, flipX: false, showVideo: ready };
          }),
        ];

        const cols = tiles.length <= 2 ? 2 : tiles.length <= 4 ? 2 : 3;
        const rows = Math.ceil(tiles.length / cols);
        const gap = 8;
        const tileW = (W - gap * (cols + 1)) / cols;
        const tileH = (H - gap * (rows + 1)) / rows;

        tiles.forEach((tile, idx) => {
          const r = Math.floor(idx / cols);
          const c = idx % cols;
          const x = gap + c * (tileW + gap);
          const y = gap + r * (tileH + gap);
          ctx.fillStyle = '#111827';
          ctx.fillRect(x, y, tileW, tileH);
          if (tile.showVideo && tile.video) {
            drawCover(ctx, tile.video, x, y, tileW, tileH, tile.flipX);
          } else {
            ctx.fillStyle = '#E2E8F0';
            ctx.font = '700 42px "Plus Jakarta Sans", system-ui, sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(tile.label.slice(0, 2).toUpperCase(), x + tileW / 2, y + tileH / 2);
            ctx.textAlign = 'left';
          }
          drawLabel(ctx, tile.label, x + 10, y + tileH - 40);
        });
        return;
      }

      // Main host OBS Virtual Camera frame (host-only OR pip base)
      if (hasHostFrame && hostVideo) {
        drawContain(ctx, hostVideo, 0, 0, W, H, mirrorRef.current);
      } else {
        ctx.fillStyle = '#1E293B';
        ctx.font = '600 28px "Plus Jakarta Sans", system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('OBS Virtual Camera Ready', W / 2, H / 2 - 14);
        ctx.fillStyle = '#94A3B8';
        ctx.font = '400 18px "DM Sans", system-ui, sans-serif';
        ctx.fillText('Select camera & mic, then click Start OBS Camera & Mic', W / 2, H / 2 + 22);
        ctx.textAlign = 'left';
      }

      // PiP inset overlay when enabled & a participant is in the room
      if (activeLayout === 'pip' && remoteParticipants.length > 0) {
        const target =
          remoteParticipants.find((p) => p.id === pinnedPeerIdRef.current) ||
          remoteParticipants[0];
        if (target) {
          const vid = remoteVideoRefs.current.get(target.id);
          const ready =
            Boolean(vid) &&
            target.camOn &&
            (vid?.videoWidth || 0) > 0 &&
            (vid?.videoHeight || 0) > 0;
          const pw = Math.round(W * 0.25);
          const ph = Math.round(pw * (9 / 16));
          const px = W - pw - 24;
          const py = H - ph - 24;

          ctx.fillStyle = '#0F172A';
          ctx.beginPath();
          ctx.roundRect(px, py, pw, ph, 10);
          ctx.fill();
          ctx.strokeStyle = 'rgba(255,255,255,0.6)';
          ctx.lineWidth = 3;
          ctx.stroke();

          ctx.save();
          ctx.beginPath();
          ctx.roundRect(px, py, pw, ph, 10);
          ctx.clip();
          if (ready && vid) {
            drawCover(ctx, vid, px, py, pw, ph, false);
          } else {
            ctx.fillStyle = '#E2E8F0';
            ctx.font = '700 32px "Plus Jakarta Sans", system-ui, sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(target.name.slice(0, 2).toUpperCase(), px + pw / 2, py + ph / 2);
            ctx.textAlign = 'left';
          }
          ctx.restore();
          drawLabel(ctx, target.name, px + 8, py + ph - 36);
        }
      }
    };

    drawIntervalRef.current = window.setInterval(renderFrame, Math.round(1000 / 30));
    return () => {
      if (drawIntervalRef.current) {
        clearInterval(drawIntervalRef.current);
        drawIntervalRef.current = null;
      }
    };
  }, []);

  const syncHostTracksToPeerConnections = () => {
    const stream = hostStreamRef.current;
    if (!stream) return;
    const videoTrack = stream.getVideoTracks()[0] || null;
    const audioTrack = stream.getAudioTracks()[0] || null;

    for (const pc of peerConnectionsRef.current.values()) {
      const senders = pc.getSenders();
      const vSender = senders.find((s) => s.track?.kind === 'video');
      const aSender = senders.find((s) => s.track?.kind === 'audio');

      if (videoTrack) {
        if (vSender) void vSender.replaceTrack(videoTrack).catch(() => {});
        else pc.addTrack(videoTrack, stream);
      }
      if (audioTrack) {
        if (aSender) void aSender.replaceTrack(audioTrack).catch(() => {});
        else pc.addTrack(audioTrack, stream);
      }
    }
  };

  const sendRoomWs = (payload: Record<string, unknown>) => {
    if (roomWsRef.current?.readyState === WebSocket.OPEN) {
      roomWsRef.current.send(JSON.stringify(payload));
    }
  };

  const startCameraAndMic = async (
    videoIdOverride?: string,
    audioIdOverride?: string,
    isAutoObsSwitch = false
  ) => {
    setMediaError('');
    setMediaNotice('');
    if (!navigator.mediaDevices?.getUserMedia) {
      setMediaError(
        'Camera/Microphone API is unavailable in this browser. Open VaniStream directly in desktop Chrome or Edge.'
      );
      return;
    }

    // Stop previous local capture tracks cleanly
    if (hostStreamRef.current) {
      hostStreamRef.current.getTracks().forEach((t) => t.stop());
      hostStreamRef.current = null;
    }

    const rawVId = videoIdOverride !== undefined ? videoIdOverride : selectedVideoId;
    const rawAId = audioIdOverride !== undefined ? audioIdOverride : selectedAudioId;
    const vId = isUsableDeviceId(rawVId) ? rawVId : '';
    const aId = isUsableDeviceId(rawAId) ? rawAId : '';

    const targetW = quality === '1080p30' ? 1920 : 1280;
    const targetH = quality === '1080p30' ? 1080 : 720;

    // Never pass hard max frameRate or empty deviceId exact constraints (breaks OBS Virtual Camera on Windows/Mac)
    const buildVideoConstraint = (deviceId: string): MediaTrackConstraints => ({
      ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
      width: { ideal: targetW },
      height: { ideal: targetH },
      frameRate: { ideal: 30 },
    });

    const buildAudioConstraint = (deviceId: string): MediaTrackConstraints => ({
      ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: false,
    });

    let stream: MediaStream | null = null;
    let missingMicReason = '';

    try {
      // Attempt 1: Preferred combined video + audio
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: buildVideoConstraint(vId),
          audio: buildAudioConstraint(aId),
        });
      } catch (err1) {
        const name1 = err1 instanceof Error ? err1.name : '';
        if (name1 === 'NotAllowedError' || name1 === 'SecurityError') {
          throw err1;
        }

        // Attempt 2: Relaxed combined default
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: true,
            audio: true,
          });
        } catch (err2) {
          const name2 = err2 instanceof Error ? err2.name : '';
          if (name2 === 'NotAllowedError' || name2 === 'SecurityError') {
            throw err2;
          }

          // Attempt 3: Capture video & audio independently so OBS Virtual Camera still works even with no mic attached
          let videoStream: MediaStream | null = null;
          let audioStream: MediaStream | null = null;

          try {
            videoStream = await navigator.mediaDevices.getUserMedia({
              video: vId ? { deviceId: { exact: vId } } : true,
            });
          } catch {
            videoStream = await navigator.mediaDevices.getUserMedia({ video: true });
          }

          try {
            audioStream = await navigator.mediaDevices.getUserMedia({
              audio: aId ? { deviceId: { exact: aId } } : true,
            });
          } catch {
            try {
              audioStream = await navigator.mediaDevices.getUserMedia({ audio: true });
            } catch {
              missingMicReason =
                'Video feed is active, but no microphone was found on this PC. Plug in or enable a mic to send audio.';
            }
          }

          const tracks: MediaStreamTrack[] = [
            ...videoStream.getVideoTracks(),
            ...(audioStream ? audioStream.getAudioTracks() : []),
          ];
          stream = new MediaStream(tracks);
        }
      }

      if (!stream || stream.getVideoTracks().length === 0) {
        throw new Error('No camera or OBS Virtual Camera feed was found.');
      }

      hostStreamRef.current = stream;

      const vTrack = stream.getVideoTracks()[0];
      const aTrack = stream.getAudioTracks()[0];
      if (vTrack) {
        vTrack.enabled = camOnRef.current;
        setActiveVideoLabel(vTrack.label || '');
        const st = vTrack.getSettings();
        if (st.width && st.height) {
          setCaptureResolution(`${st.width}×${st.height}`);
        }
      }
      if (aTrack) {
        aTrack.enabled = micOnRef.current;
      }

      if (hostVideoRef.current) {
        hostVideoRef.current.srcObject = stream;
        void hostVideoRef.current.play().catch(() => {});
      }

      // Connect host mic to mixer + live meter
      const ctx = ensureAudioMixer();
      if (hostMicSrcRef.current) {
        try {
          hostMicSrcRef.current.disconnect();
        } catch {
          // ignore
        }
        hostMicSrcRef.current = null;
      }
      if (aTrack && mixDestRef.current && analyserRef.current) {
        const micSrc = ctx.createMediaStreamSource(new MediaStream([aTrack]));
        const micGain = hostMicGainRef.current || ctx.createGain();
        micGain.gain.value = micOnRef.current ? 1 : 0;
        hostMicGainRef.current = micGain;
        micSrc.connect(micGain);
        micGain.connect(mixDestRef.current);
        micGain.connect(analyserRef.current);
        hostMicSrcRef.current = micSrc;
      }

      setIsCameraActive(true);
      const { obsCam } = await enumerateMediaDevices(false);

      // Auto-switch to OBS Virtual Camera once permission unlocks real device labels!
      if (
        !isAutoObsSwitch &&
        videoIdOverride === undefined &&
        obsCam &&
        isUsableDeviceId(obsCam.deviceId) &&
        vTrack &&
        !/obs|virtual/i.test(vTrack.label) &&
        obsCam.deviceId !== vTrack.getSettings().deviceId
      ) {
        setSelectedVideoId(obsCam.deviceId);
        void startCameraAndMic(obsCam.deviceId, aTrack?.getSettings().deviceId || aId, true);
        return;
      }

      // Update device selections from actual active tracks
      if (vTrack?.getSettings().deviceId) {
        setSelectedVideoId(vTrack.getSettings().deviceId!);
      }
      if (aTrack?.getSettings().deviceId) {
        setSelectedAudioId(aTrack.getSettings().deviceId!);
      }

      if (missingMicReason) {
        setMediaNotice(missingMicReason);
      } else if (vTrack && /obs|virtual/i.test(vTrack.label)) {
        setMediaNotice(`Connected to ${vTrack.label}.`);
      }

      // Push live OBS camera + mic tracks to any already-joined participants
      syncHostTracksToPeerConnections();
      sendRoomWs({
        type: 'peer:update',
        camOn: camOnRef.current,
        micOn: Boolean(aTrack) && micOnRef.current,
      });
    } catch (err) {
      const name = err instanceof Error ? err.name : '';
      const msg = err instanceof Error ? err.message : String(err);
      if (isEmbeddedIframe && /denied|disallowed|policy/i.test(msg)) {
        setMediaError(
          'Camera/Mic permission is blocked inside the embedded preview frame. Click "Open Direct Studio in Full Tab" above.'
        );
      } else if (name === 'NotAllowedError') {
        setMediaError(
          'Camera permission was denied. Click the lock/camera icon in the browser address bar → Allow Camera & Microphone → then retry.'
        );
      } else if (name === 'NotFoundError' || /device not found/i.test(msg)) {
        setMediaError(
          'Browser could not find an active camera or OBS Virtual Camera. In OBS Studio confirm "Start Virtual Camera" is ON (or restart the browser tab after starting OBS), then click Refresh Devices.'
        );
      } else if (name === 'NotReadableError') {
        setMediaError(
          'OBS Virtual Camera or Webcam is currently locked by another app (Zoom/Meet/Teams). Close other video apps and click Start again.'
        );
      } else {
        setMediaError(
          msg ||
            'Could not access OBS Virtual Camera or Microphone. Make sure OBS Virtual Camera is started.'
        );
      }
    }
  };

  const stopCameraAndMic = () => {
    stopBroadcastOnly();
    if (hostStreamRef.current) {
      hostStreamRef.current.getTracks().forEach((t) => t.stop());
      hostStreamRef.current = null;
    }
    if (hostMicSrcRef.current) {
      try {
        hostMicSrcRef.current.disconnect();
      } catch {
        // ignore
      }
      hostMicSrcRef.current = null;
    }
    if (hostVideoRef.current) {
      hostVideoRef.current.srcObject = null;
    }
    setIsCameraActive(false);
    setActiveVideoLabel('');
    setMediaNotice('');
    setCaptureResolution('');
    sendRoomWs({ type: 'peer:update', camOn: false, micOn: false });
  };

  const toggleHostCam = () => {
    setCamOn((prev) => {
      const next = !prev;
      const track = hostStreamRef.current?.getVideoTracks()[0];
      if (track) track.enabled = next;
      sendRoomWs({ type: 'peer:update', camOn: next });
      return next;
    });
  };

  const toggleHostMic = () => {
    setMicOn((prev) => {
      const next = !prev;
      const track = hostStreamRef.current?.getAudioTracks()[0];
      if (track) track.enabled = next;
      if (hostMicGainRef.current) hostMicGainRef.current.gain.value = next ? 1 : 0;
      sendRoomWs({ type: 'peer:update', micOn: next });
      return next;
    });
  };

  // WebRTC peer helper (host creates offers to newly joined participants)
  const closePeerConnection = (peerId: string) => {
    const pc = peerConnectionsRef.current.get(peerId);
    if (pc) {
      pc.close();
      peerConnectionsRef.current.delete(peerId);
    }
    remoteStreamsRef.current.delete(peerId);
    detachRemoteAudioFromMixer(peerId);
    remoteVideoRefs.current.delete(peerId);
    setRemoteStreamsVersion((v) => v + 1);
  };

  const createPeerConnection = (targetPeerId: string): RTCPeerConnection => {
    const existing = peerConnectionsRef.current.get(targetPeerId);
    if (existing) existing.close();

    const pc = new RTCPeerConnection(RTC_CONFIG);
    peerConnectionsRef.current.set(targetPeerId, pc);

    if (hostStreamRef.current) {
      for (const track of hostStreamRef.current.getTracks()) {
        pc.addTrack(track, hostStreamRef.current);
      }
    }

    pc.onicecandidate = (ev) => {
      if (ev.candidate) {
        sendRoomWs({
          type: 'signal',
          targetPeerId,
          signal: { type: 'candidate', candidate: ev.candidate },
        });
      }
    };

    pc.ontrack = (ev) => {
      let stream = remoteStreamsRef.current.get(targetPeerId);
      if (!stream) {
        stream = new MediaStream();
        remoteStreamsRef.current.set(targetPeerId, stream);
      }
      if (!stream.getTracks().some((t) => t.id === ev.track.id)) {
        stream.addTrack(ev.track);
      }
      if (ev.track.kind === 'audio') {
        attachRemoteAudioToMixer(targetPeerId, stream);
      }
      setRemoteStreamsVersion((v) => v + 1);
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
        if (peerConnectionsRef.current.get(targetPeerId) === pc) {
          closePeerConnection(targetPeerId);
        }
      }
    };

    return pc;
  };

  const initiateOffer = async (targetPeerId: string) => {
    const pc = createPeerConnection(targetPeerId);
    try {
      const offer = await pc.createOffer({
        offerToReceiveAudio: true,
        offerToReceiveVideo: true,
      });
      await pc.setLocalDescription(offer);
      sendRoomWs({
        type: 'signal',
        targetPeerId,
        signal: { type: 'offer', sdp: offer },
      });
    } catch {
      // ignore negotiation error
    }
  };

  const applySnapshot = (snapshot: RoomSnapshot) => {
    setPeers(snapshot.peers);
    setMessages(snapshot.messages);
  };

  // Connect to /ws/direct-room as authoritative host
  useEffect(() => {
    intentionallyUnmountedRef.current = false;

    const connectRoom = () => {
      if (intentionallyUnmountedRef.current) return;
      const ws = new WebSocket(buildWsUrl('/ws/direct-room'));
      roomWsRef.current = ws;

      ws.onopen = () => {
        setRoomConnected(true);
        ws.send(
          JSON.stringify({
            type: 'join',
            roomId: roomIdRef.current,
            role: 'host',
            peerId: selfPeerIdRef.current || undefined,
            name: hostNameRef.current || 'Studio Host',
            micOn: micOnRef.current,
            camOn: camOnRef.current && Boolean(hostStreamRef.current),
          })
        );
      };

      ws.onmessage = async (ev) => {
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(String(ev.data)) as Record<string, unknown>;
        } catch {
          return;
        }

        const type = String(msg.type || '');
        if (type === 'room:joined') {
          selfPeerIdRef.current = String(msg.peerId || '');
          const snapshot = msg.snapshot as RoomSnapshot;
          applySnapshot(snapshot);
          // Initiate WebRTC offers to any participants already waiting in the room
          for (const p of snapshot.peers) {
            if (p.role === 'participant' && p.id !== selfPeerIdRef.current) {
              void initiateOffer(p.id);
            }
          }
        } else if (type === 'peer:joined') {
          const peer = msg.peer as RoomPeer;
          const snapshot = msg.snapshot as RoomSnapshot;
          applySnapshot(snapshot);
          if (peer.role === 'participant' && peer.id !== selfPeerIdRef.current) {
            void initiateOffer(peer.id);
          }
        } else if (type === 'peer:updated' || type === 'room:state') {
          const snapshot = msg.snapshot as RoomSnapshot;
          applySnapshot(snapshot);
        } else if (type === 'peer:left') {
          const leftId = String(msg.peerId || '');
          closePeerConnection(leftId);
          if (pinnedPeerIdRef.current === leftId) setPinnedPeerId('');
          const snapshot = msg.snapshot as RoomSnapshot;
          applySnapshot(snapshot);
        } else if (type === 'chat:message') {
          const chatMsg = msg.message as RoomChatMessage;
          setMessages((prev) =>
            prev.some((m) => m.id === chatMsg.id) ? prev : [...prev.slice(-49), chatMsg]
          );
        } else if (type === 'signal') {
          const fromPeerId = String(msg.fromPeerId || '');
          const signal = msg.signal as {
            type?: string;
            sdp?: RTCSessionDescriptionInit;
            candidate?: RTCIceCandidateInit;
          };
          if (!fromPeerId || !signal) return;
          let pc = peerConnectionsRef.current.get(fromPeerId);
          if (signal.type === 'offer' && signal.sdp) {
            pc = createPeerConnection(fromPeerId);
            await pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            sendRoomWs({
              type: 'signal',
              targetPeerId: fromPeerId,
              signal: { type: 'answer', sdp: answer },
            });
          } else if (signal.type === 'answer' && signal.sdp && pc) {
            await pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));
          } else if (signal.type === 'candidate' && signal.candidate && pc) {
            try {
              await pc.addIceCandidate(new RTCIceCandidate(signal.candidate));
            } catch {
              // ignore stale candidate
            }
          }
        }
      };

      ws.onclose = () => {
        setRoomConnected(false);
        if (!intentionallyUnmountedRef.current) {
          reconnectTimerRef.current = window.setTimeout(connectRoom, 2500);
        }
      };
    };

    connectRoom();

    return () => {
      intentionallyUnmountedRef.current = true;
      if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
      stopBroadcastOnly();
      stopMeterLoop();
      for (const peerId of Array.from(peerConnectionsRef.current.keys())) {
        closePeerConnection(peerId);
      }
      if (hostStreamRef.current) {
        hostStreamRef.current.getTracks().forEach((t) => t.stop());
        hostStreamRef.current = null;
      }
      if (audioCtxRef.current) {
        void audioCtxRef.current.close().catch(() => {});
        audioCtxRef.current = null;
      }
      if (roomWsRef.current) {
        try {
          roomWsRef.current.send(JSON.stringify({ type: 'leave' }));
          roomWsRef.current.close();
        } catch {
          // ignore
        }
        roomWsRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomId]);

  const stopBroadcastOnly = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        // ignore
      }
    }
    mediaRecorderRef.current = null;
    if (liveWsRef.current) {
      try {
        if (liveWsRef.current.readyState === WebSocket.OPEN) {
          liveWsRef.current.send(JSON.stringify({ type: 'stop' }));
        }
        liveWsRef.current.close();
      } catch {
        // ignore
      }
    }
    liveWsRef.current = null;
    sendRoomWs({ type: 'host:live-status', live: false });
  };

  const resolveChannelUrl = (ch: ChannelDraft) =>
    ch.preset === 'primary'
      ? 'rtmps://a.rtmps.youtube.com:443/live2'
      : ch.preset === 'backup'
      ? 'rtmps://b.rtmps.youtube.com:443/live2?backup=1'
      : ch.customUrl.trim();

  const updateChannel = (id: string, patch: Partial<ChannelDraft>) => {
    setChannels((prev) => prev.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  };

  const addChannel = () => {
    if (channels.length >= 4) return;
    const nextNum = channels.length + 1;
    setChannels((prev) => [
      ...prev,
      {
        id: `ch-${Date.now()}`,
        label: `YouTube Channel ${nextNum}`,
        preset: 'primary',
        customUrl: 'rtmps://a.rtmps.youtube.com:443/live2',
        streamKey: '',
        showKey: false,
      },
    ]);
  };

  const removeChannel = (id: string) => {
    if (channels.length <= 2) return;
    setChannels((prev) =>
      prev.filter((c) => c.id !== id).map((c, idx) => ({ ...c, label: `YouTube Channel ${idx + 1}` }))
    );
  };

  const activeKeyCount = channels.filter((c) => c.streamKey.trim().length > 0).length;

  const handleGoLive = (e: React.FormEvent) => {
    e.preventDefault();
    setStreamError('');

    if (!isCameraActive || !outputCanvasRef.current) {
      setStreamError('Start OBS Virtual Camera & Mic first.');
      return;
    }

    const targets: RtmpTargetConfig[] = channels
      .filter((c) => c.streamKey.trim())
      .map((c) => ({
        label: c.label,
        rtmpUrl: resolveChannelUrl(c),
        streamKey: c.streamKey.trim(),
      }));

    if (targets.length === 0) {
      setStreamError('Enter at least 1 YouTube Stream Key to go live.');
      return;
    }

    stopBroadcastOnly();
    ensureAudioMixer();

    const canvasVideoStream = outputCanvasRef.current.captureStream(30);
    const outTracks: MediaStreamTrack[] = [...canvasVideoStream.getVideoTracks()];
    if (mixDestRef.current) {
      outTracks.push(...mixDestRef.current.stream.getAudioTracks());
    }
    const broadcastStream = new MediaStream(outTracks);

    const ws = new WebSocket(buildWsUrl('/ws/live-screen'));
    liveWsRef.current = ws;

    ws.onopen = () => {
      ws.send(
        JSON.stringify({
          type: 'start',
          zoomId: `Direct Live · ${hostName.trim() || 'Studio'}`,
          quality,
          crop: { topPct: 0, bottomPct: 0, leftPct: 0, rightPct: 0, mirrorHorizontal: false },
          targets,
        })
      );

      const mimeCandidates = [
        'video/webm;codecs=h264,opus',
        'video/webm;codecs=vp8,opus',
        'video/webm',
      ];
      const mimeType =
        mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m)) || 'video/webm';

      const recorder = new MediaRecorder(broadcastStream, {
        mimeType,
        videoBitsPerSecond: quality === '1080p30' ? 4_500_000 : 3_500_000,
        audioBitsPerSecond: 160_000,
      });
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0 && ws.readyState === WebSocket.OPEN) {
          ws.send(ev.data);
        }
      };

      recorder.start(250);
    };

    ws.onmessage = (ev) => {
      try {
        const payload = JSON.parse(String(ev.data)) as {
          type?: string;
          status?: ZoomLiveStatus;
          error?: string;
        };
        if (payload.type === 'status' && payload.status) {
          setLiveStatus(payload.status);
          sendRoomWs({
            type: 'host:live-status',
            live: payload.status.state === 'live',
          });
        } else if (payload.type === 'error' && payload.error) {
          setStreamError(payload.error);
          stopBroadcastOnly();
        }
      } catch {
        // ignore
      }
    };

    ws.onerror = () => {
      setStreamError('Live WebSocket connection interrupted.');
    };
  };

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(shareableJoinUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      setCopiedLink(false);
    }
  };

  const handleRotateRoom = () => {
    if (isStreaming) return;
    setPeers([]);
    setMessages([]);
    setPinnedPeerId('');
    setRoomId(generateRoomId());
  };

  const handleSendChat = (e: React.FormEvent) => {
    e.preventDefault();
    const text = chatInput.trim();
    if (!text) return;
    sendRoomWs({ type: 'chat:send', text });
    setChatInput('');
  };

  const formatElapsed = (sec: number) => {
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const canvasW = quality === '1080p30' ? 1920 : 1280;
  const canvasH = quality === '1080p30' ? 1080 : 720;

  // Trigger re-render dependency consumption cleanly
  void remoteStreamsVersion;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Left 8 Cols: Direct OBS Virtual Camera, Studio Output & Participant Link */}
      <div className="lg:col-span-8 space-y-6">
        <section className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h1 className="font-display text-xl sm:text-2xl font-bold text-slate-900 tracking-tight text-balance">
                Direct Live Studio — OBS Camera → Multi YouTube
              </h1>
              <p className="text-xs sm:text-sm text-slate-600">
                No Zoom needed. Use OBS Virtual Camera & studio mic to stream simultaneously to multiple YouTube channels and invite participants with a direct join link.
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0 self-start sm:self-auto">
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium ${
                  roomConnected
                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                    : 'bg-slate-100 text-slate-600 border border-slate-200'
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    roomConnected ? 'bg-emerald-600' : 'bg-slate-400'
                  }`}
                />
                {roomConnected ? `Room Ready · ${participants.length} Joined` : 'Connecting Room...'}
              </span>
            </div>
          </div>

          {isEmbeddedIframe && (
            <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-amber-900">
              <div className="flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" aria-hidden="true" />
                <span>
                  For reliable OBS Virtual Camera & microphone access, open Direct Live Studio in its own browser tab.
                </span>
              </div>
              <a
                href={standaloneDirectUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <span>Open Direct Studio in Full Tab</span>
                <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
              </a>
            </div>
          )}

          {/* Shareable Participant Join Link Bar */}
          <div className="p-3 bg-blue-50/70 border border-blue-200 rounded-lg space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-950">
                <Link2 className="w-3.5 h-3.5 text-blue-700" aria-hidden="true" />
                <span>Participant Join Link (Share like Zoom)</span>
              </span>
              <button
                type="button"
                disabled={isStreaming}
                onClick={handleRotateRoom}
                className="text-[11px] font-medium text-blue-700 hover:text-blue-900 disabled:opacity-50 cursor-pointer"
              >
                Generate New Link
              </button>
            </div>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                readOnly
                value={shareableJoinUrl}
                aria-label="Shareable participant join link"
                className="flex-1 px-3 py-2 font-mono text-xs bg-white border border-blue-200 rounded-lg text-slate-800 focus:outline-none"
              />
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleCopyLink()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                >
                  {copiedLink ? (
                    <>
                      <Check className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Copy Link</span>
                    </>
                  )}
                </button>
                <a
                  href={shareableJoinUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-blue-800 bg-white border border-blue-200 hover:bg-blue-100 rounded-lg transition-colors whitespace-nowrap"
                >
                  <span>Test Join</span>
                  <ExternalLink className="w-3 h-3" aria-hidden="true" />
                </a>
              </div>
            </div>
            {isPrivatePreviewHost && (
              <div className="p-2.5 bg-amber-50 border border-amber-200 rounded-lg flex items-start gap-2 text-[11px] text-amber-950 leading-relaxed">
                <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-700" aria-hidden="true" />
                <span>
                  This is a <strong>private preview link</strong> (only your Google account can open it — others will see <strong>Google 403</strong>). Click <strong>Publish</strong> in AI Studio first, then open the public published URL on your studio PC so both <strong>Participant Join Links</strong> and <strong>Install App</strong> work for everyone.
                </span>
              </div>
            )}
          </div>

          {/* Device Pickers: OBS Virtual Camera + Microphone + Host Name */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <div className="flex items-center justify-between mb-1">
                <label htmlFor="obs-camera-select" className="text-xs font-medium text-slate-700">
                  Camera / OBS Virtual Cam
                </label>
                {detectedObs && (
                  <span className="text-[10px] font-semibold text-emerald-700">OBS Detected</span>
                )}
              </div>
              <select
                id="obs-camera-select"
                value={selectedVideoId}
                onChange={(e) => {
                  const nextId = e.target.value;
                  setSelectedVideoId(nextId);
                  if (isCameraActive) void startCameraAndMic(nextId, selectedAudioId);
                }}
                className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500"
              >
                {videoDevices.filter((d) => d.label).length === 0 ? (
                  <option value="">Auto-detect (Prefer OBS Virtual Cam)</option>
                ) : (
                  videoDevices.map((d, i) => (
                    <option key={d.deviceId || i} value={d.deviceId}>
                      {d.label || `Camera ${i + 1}`}
                    </option>
                  ))
                )}
              </select>
            </div>

            <div>
              <label htmlFor="studio-mic-select" className="block text-xs font-medium text-slate-700 mb-1">
                Studio Microphone
              </label>
              <select
                id="studio-mic-select"
                value={selectedAudioId}
                onChange={(e) => {
                  const nextId = e.target.value;
                  setSelectedAudioId(nextId);
                  if (isCameraActive) void startCameraAndMic(selectedVideoId, nextId);
                }}
                className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500"
              >
                {audioDevices.filter((d) => d.label).length === 0 ? (
                  <option value="">Auto-detect Microphone (Optional)</option>
                ) : (
                  audioDevices.map((d, i) => (
                    <option key={d.deviceId || i} value={d.deviceId}>
                      {d.label || `Microphone ${i + 1}`}
                    </option>
                  ))
                )}
              </select>
            </div>

            <div>
              <label htmlFor="direct-host-name" className="block text-xs font-medium text-slate-700 mb-1">
                Host / Studio Name
              </label>
              <input
                id="direct-host-name"
                type="text"
                value={hostName}
                onChange={(e) => {
                  const val = e.target.value;
                  setHostName(val);
                  sendRoomWs({ type: 'peer:update', name: val });
                }}
                placeholder="Studio Host"
                className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500"
              />
            </div>
          </div>

          {/* Primary Device Actions */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex flex-wrap items-center gap-2.5">
              {!isCameraActive ? (
                <button
                  type="button"
                  onClick={() => void startCameraAndMic()}
                  className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Camera className="w-4 h-4" aria-hidden="true" />
                  <span>Start OBS Camera & Mic</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={stopCameraAndMic}
                  className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                >
                  <CameraOff className="w-4 h-4" aria-hidden="true" />
                  <span>Stop Camera</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => void enumerateMediaDevices(false)}
                title="Refresh OBS / Camera / Mic list"
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Refresh Devices</span>
              </button>

              {isCameraActive && (
                <>
                  <button
                    type="button"
                    onClick={toggleHostMic}
                    className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                      micOn
                        ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                        : 'border-red-300 bg-red-50 text-red-700'
                    }`}
                  >
                    {micOn ? <Mic className="w-3.5 h-3.5" /> : <MicOff className="w-3.5 h-3.5" />}
                    <span>{micOn ? 'Mic ON' : 'Muted'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={toggleHostCam}
                    className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                      camOn
                        ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                        : 'border-red-300 bg-red-50 text-red-700'
                    }`}
                  >
                    {camOn ? <Camera className="w-3.5 h-3.5" /> : <CameraOff className="w-3.5 h-3.5" />}
                    <span>{camOn ? 'Cam ON' : 'Cam OFF'}</span>
                  </button>
                </>
              )}

              <button
                type="button"
                onClick={() => setMirrorVideo((m) => !m)}
                className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                  mirrorVideo
                    ? 'border-slate-900 bg-slate-900 text-white'
                    : 'border-slate-200 bg-white text-slate-600'
                }`}
              >
                <FlipHorizontal2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Un-mirror</span>
              </button>
            </div>

            {isCameraActive && captureResolution && (
              <span className="font-mono text-xs tabular-nums text-slate-600">
                {activeVideoLabel ? `${activeVideoLabel} · ` : ''}
                {captureResolution} · 30fps
              </span>
            )}
          </div>

          {mediaNotice && (
            <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg flex items-start gap-2 text-xs text-emerald-800">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" aria-hidden="true" />
              <span>{mediaNotice}</span>
            </div>
          )}

          {mediaError && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-lg flex items-start gap-2 text-xs text-red-700">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{mediaError}</span>
            </div>
          )}
        </section>

        {/* Live 16:9 Studio Broadcast Monitor (30fps) */}
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Live Broadcast Output Preview (30fps)
              </h2>
              <p className="text-xs text-slate-500">
                This exact clean 16:9 frame is sent simultaneously to all connected YouTube channels
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                {(
                  [
                    { id: 'host-only', label: 'OBS Only' },
                    { id: 'pip', label: 'OBS + PiP' },
                    { id: 'grid', label: 'Grid' },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setLayout(item.id)}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                      layout === item.id
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-1.5 px-2.5 py-1 bg-slate-100 rounded-md">
                <Volume2 className="w-3.5 h-3.5 text-slate-600" aria-hidden="true" />
                <canvas
                  ref={meterCanvasRef}
                  width={64}
                  height={16}
                  aria-label="Live studio audio level meter"
                />
              </div>

              {isStreaming && (
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-600">
                  <span className="w-2 h-2 rounded-full bg-red-600 animate-pulse" />
                  Live ×{liveStatus?.targetCount || 1}
                </span>
              )}
            </div>
          </div>

          <div className="relative aspect-video bg-slate-950 flex items-center justify-center overflow-hidden">
            {/* Hidden raw OBS Virtual Camera video element feeding the 30fps compositor canvas */}
            <video ref={hostVideoRef} muted autoPlay playsInline className="hidden" />
            <canvas
              ref={outputCanvasRef}
              width={canvasW}
              height={canvasH}
              className="w-full h-full object-contain"
            />
          </div>

          <div className="px-4 py-3 border-t border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-3 text-xs">
            <label className="inline-flex items-center gap-2 font-medium text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={streamParticipantsAudio}
                onChange={(e) => setStreamParticipantsAudio(e.target.checked)}
                className="rounded border-slate-300 accent-red-600"
              />
              <span>Include Participant Voices in YouTube Broadcast</span>
            </label>

            <button
              type="button"
              onClick={() => setHearParticipantsLocally((h) => !h)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border cursor-pointer ${
                hearParticipantsLocally
                  ? 'border-slate-300 bg-white text-slate-700'
                  : 'border-amber-300 bg-amber-50 text-amber-800'
              }`}
            >
              {hearParticipantsLocally ? (
                <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <VolumeX className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span>
                {hearParticipantsLocally ? 'Room Speakers ON' : 'Room Speakers Muted'}
              </span>
            </button>
          </div>
        </section>

        {/* Connected Participants & Live Room Chat */}
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-3">
            <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              <button
                type="button"
                onClick={() => setSideTab('participants')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                  sideTab === 'participants'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Users className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Participants ({participants.length})</span>
              </button>
              <button
                type="button"
                onClick={() => setSideTab('chat')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                  sideTab === 'chat'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <MessageSquare className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Room Chat ({messages.length})</span>
              </button>
            </div>

            {sideTab === 'participants' && participants.length > 0 && (
              <button
                type="button"
                onClick={() => sendRoomWs({ type: 'host:mute-all' })}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200 hover:bg-amber-100 rounded-lg cursor-pointer"
              >
                <MicOff className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Mute All</span>
              </button>
            )}
          </div>

          <div className="p-4">
            {sideTab === 'participants' ? (
              participants.length === 0 ? (
                <div className="py-6 text-center space-y-1">
                  <div className="text-xs font-semibold text-slate-700">
                    No participants have joined yet
                  </div>
                  <p className="text-xs text-slate-500">
                    Share the join link above — anyone can join directly in their browser without Zoom.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {participants.map((peer) => (
                    <RemotePeerTile
                      key={peer.id}
                      peer={peer}
                      stream={remoteStreamsRef.current.get(peer.id)}
                      pinned={pinnedPeerId === peer.id}
                      hearLocally={hearParticipantsLocally}
                      onTogglePin={() => {
                        const next = pinnedPeerId === peer.id ? '' : peer.id;
                        setPinnedPeerId(next);
                        if (next && layout === 'host-only') setLayout('pip');
                      }}
                      onMute={() => sendRoomWs({ type: 'host:mute-peer', targetPeerId: peer.id })}
                      onRemove={() =>
                        sendRoomWs({ type: 'host:remove-peer', targetPeerId: peer.id })
                      }
                      videoRefSetter={(id, el) => {
                        if (el) remoteVideoRefs.current.set(id, el);
                        else remoteVideoRefs.current.delete(id);
                      }}
                    />
                  ))}
                </div>
              )
            ) : (
              <div className="space-y-3">
                <div className="h-48 overflow-y-auto space-y-2 pr-1">
                  {messages.length === 0 ? (
                    <div className="h-full flex items-center justify-center text-xs text-slate-400">
                      Messages from participants will appear here in real time.
                    </div>
                  ) : (
                    messages.map((m) => (
                      <div key={m.id} className="text-xs">
                        <span
                          className={`font-semibold mr-1.5 ${
                            m.role === 'host' ? 'text-red-700' : 'text-slate-900'
                          }`}
                        >
                          {m.name}
                          {m.role === 'host' ? ' (Host)' : ''}:
                        </span>
                        <span className="text-slate-700 break-words">{m.text}</span>
                      </div>
                    ))
                  )}
                </div>
                <form onSubmit={handleSendChat} className="flex gap-2">
                  <input
                    type="text"
                    value={chatInput}
                    onChange={(e) => setChatInput(e.target.value)}
                    placeholder="Send a message to all participants..."
                    className="flex-1 px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500"
                  />
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Send</span>
                  </button>
                </form>
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Right 4 Cols: Multi-Channel Simultaneous YouTube Live Panel (up to 4 channels) */}
      <div className="lg:col-span-4 space-y-6">
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Multi-Channel YouTube Live
              </h2>
              <p className="text-xs text-slate-500">
                Go live simultaneously on up to 4 YouTube channels at 30fps
              </p>
            </div>
            {channels.length < 4 && (
              <button
                type="button"
                disabled={isStreaming}
                onClick={addChannel}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 rounded-lg whitespace-nowrap cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Add</span>
              </button>
            )}
          </div>

          <form onSubmit={handleGoLive} className="p-4 space-y-4">
            <div>
              <label
                htmlFor="direct-quality"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Output Quality (Locked 30fps)
              </label>
              <select
                id="direct-quality"
                value={quality}
                disabled={isStreaming}
                onChange={(e) => setQuality(e.target.value as BroadcastQuality)}
                className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500 disabled:bg-slate-50"
              >
                <option value="720p30">720p HD · 30fps (3.2 Mbps · Best for 2–4 Channels)</option>
                <option value="1080p30">1080p Full HD · 30fps (4.5 Mbps)</option>
              </select>
            </div>

            {channels.map((ch, idx) => (
              <div
                key={ch.id}
                className="p-3 bg-slate-50 border border-slate-200 rounded-lg space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-semibold text-slate-800">
                    {ch.label}
                    {idx > 0 ? ' (Simultaneous)' : ''}
                  </div>
                  {idx >= 2 && !isStreaming && (
                    <button
                      type="button"
                      onClick={() => removeChannel(ch.id)}
                      aria-label={`Remove ${ch.label}`}
                      className="text-slate-400 hover:text-red-600 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>

                <select
                  value={ch.preset}
                  disabled={isStreaming}
                  onChange={(e) =>
                    updateChannel(ch.id, {
                      preset: e.target.value as 'primary' | 'backup' | 'custom',
                    })
                  }
                  className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-red-500"
                >
                  <option value="primary">YouTube Primary RTMPS (Port 443)</option>
                  <option value="backup">YouTube Backup RTMPS (Port 443)</option>
                  <option value="custom">Custom RTMPS / RTMP URL</option>
                </select>

                {ch.preset === 'custom' && (
                  <input
                    type="text"
                    value={ch.customUrl}
                    disabled={isStreaming}
                    onChange={(e) => updateChannel(ch.id, { customUrl: e.target.value })}
                    className="w-full px-2.5 py-1.5 font-mono text-xs bg-white border border-slate-300 rounded-md"
                  />
                )}

                <div className="relative">
                  <input
                    type={ch.showKey ? 'text' : 'password'}
                    value={ch.streamKey}
                    disabled={isStreaming}
                    onChange={(e) => updateChannel(ch.id, { streamKey: e.target.value })}
                    placeholder={`YouTube Stream Key ${idx + 1}`}
                    autoComplete="off"
                    className="w-full pl-3 pr-9 py-2 font-mono text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-red-500"
                  />
                  <button
                    type="button"
                    onClick={() => updateChannel(ch.id, { showKey: !ch.showKey })}
                    aria-label={`Toggle ${ch.label} Stream Key`}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    {ch.showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            ))}

            {isStreaming ? (
              <button
                type="button"
                onClick={stopBroadcastOnly}
                className="w-full py-2.5 px-4 inline-flex items-center justify-center gap-2 text-sm font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
              >
                <Square className="w-4 h-4 fill-current" aria-hidden="true" />
                <span>Stop Multi-Channel Broadcast</span>
              </button>
            ) : (
              <button
                type="submit"
                disabled={!isCameraActive || activeKeyCount === 0}
                className="w-full py-2.5 px-4 inline-flex items-center justify-center gap-2 text-sm font-semibold text-white bg-red-600 hover:bg-red-700 disabled:bg-slate-200 disabled:text-slate-500 rounded-lg transition-colors cursor-pointer"
              >
                <Radio className="w-4 h-4" aria-hidden="true" />
                <span>
                  {!isCameraActive
                    ? 'Start OBS Camera First'
                    : activeKeyCount === 0
                    ? 'Enter YouTube Stream Key(s)'
                    : activeKeyCount === 1
                    ? 'Go Live on YouTube (30fps)'
                    : `Go Live on ${activeKeyCount} YouTube Channels (30fps)`}
                </span>
              </button>
            )}

            {(streamError || liveStatus?.lastError) && (
              <div className="p-3 bg-red-50 border border-red-200 rounded-lg flex items-start gap-2 text-xs text-red-700">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{streamError || liveStatus?.lastError}</span>
              </div>
            )}

            {liveStatus && liveStatus.state !== 'idle' && (
              <div className="pt-3 border-t border-slate-200 space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-700 flex items-center gap-1.5">
                    {liveStatus.state === 'live' ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                    ) : (
                      <Radio className="w-4 h-4 text-amber-600" />
                    )}
                    <span>
                      {liveStatus.state === 'live'
                        ? `Live on ${liveStatus.targetCount} YouTube ${
                            liveStatus.targetCount > 1 ? 'Channels' : 'Channel'
                          }`
                        : liveStatus.state === 'connecting'
                        ? 'Connecting to YouTube...'
                        : liveStatus.state === 'error'
                        ? 'Stream Disconnected'
                        : 'Broadcast Ended'}
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowLogs((s) => !s)}
                    className="inline-flex items-center gap-1 text-slate-500 hover:text-slate-900 cursor-pointer"
                  >
                    <Terminal className="w-3.5 h-3.5" />
                    <span>{showLogs ? 'Hide Logs' : 'Logs'}</span>
                  </button>
                </div>

                <div className="grid grid-cols-4 gap-2 p-2.5 bg-slate-50 border border-slate-200 rounded-lg text-center">
                  <div>
                    <div className="text-[11px] text-slate-500">Elapsed</div>
                    <div className="font-mono text-xs font-semibold tabular-nums text-slate-900">
                      {formatElapsed(liveStatus.elapsedSec)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500">FPS</div>
                    <div className="font-mono text-xs font-semibold tabular-nums text-slate-900">
                      {liveStatus.fps.toFixed(1)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500">Bitrate</div>
                    <div className="font-mono text-xs font-semibold tabular-nums text-slate-900">
                      {liveStatus.bitrate}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500">Speed</div>
                    <div className="font-mono text-xs font-semibold tabular-nums text-slate-900">
                      {liveStatus.speed}
                    </div>
                  </div>
                </div>

                {showLogs && liveStatus.logs.length > 0 && (
                  <div className="p-2.5 bg-slate-950 text-slate-300 font-mono text-[11px] rounded-lg max-h-36 overflow-y-auto space-y-1">
                    {liveStatus.logs.map((line, i) => (
                      <div key={i} className="break-all leading-tight">
                        {line}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </form>
        </section>

        {/* Quick Studio Setup Guide */}
        <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-2.5 text-xs text-slate-600">
          <h3 className="font-semibold text-slate-900">Studio Setup (OBS Virtual Camera)</h3>
          <ol className="list-decimal list-inside space-y-1.5 leading-relaxed">
            <li>Open OBS Studio in your studio PC and click <strong>Start Virtual Camera</strong>.</li>
            <li>Select <strong>OBS Virtual Camera</strong> and your studio microphone above.</li>
            <li>Copy the <strong>Participant Join Link</strong> and send it to students/co-teachers — no Zoom app required.</li>
            <li>Paste 2, 3, or 4 YouTube Stream Keys and click <strong>Go Live</strong>.</li>
          </ol>
        </section>
      </div>
    </div>
  );
}

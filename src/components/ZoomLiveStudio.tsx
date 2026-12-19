import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Crop,
  ExternalLink,
  Eye,
  EyeOff,
  FlipHorizontal2,
  Mic,
  MicOff,
  Monitor,
  MonitorOff,
  Radio,
  Square,
  Terminal,
  Video,
  Volume2,
} from 'lucide-react';
import type {
  BroadcastQuality,
  RtmpTargetConfig,
  VideoCropConfig,
  ZoomLiveStatus,
} from '../types';

const ZOOM_ACCOUNT_STORAGE_KEY = 'vanistream_zoom_account_v1';
const ZOOM_MEETING_STORAGE_KEY = 'vanistream_zoom_meeting_v1';
const ZOOM_CROP_STORAGE_KEY = 'vanistream_zoom_crop_v1';

const DEFAULT_CROP: VideoCropConfig = {
  topPct: 17,
  bottomPct: 22,
  leftPct: 4,
  rightPct: 3,
  mirrorHorizontal: false,
};

function loadSavedCrop(): VideoCropConfig {
  try {
    const raw = localStorage.getItem(ZOOM_CROP_STORAGE_KEY);
    if (!raw) return DEFAULT_CROP;
    const parsed = JSON.parse(raw) as Partial<VideoCropConfig>;
    return {
      topPct: typeof parsed.topPct === 'number' ? parsed.topPct : DEFAULT_CROP.topPct,
      bottomPct: typeof parsed.bottomPct === 'number' ? parsed.bottomPct : DEFAULT_CROP.bottomPct,
      leftPct: typeof parsed.leftPct === 'number' ? parsed.leftPct : DEFAULT_CROP.leftPct,
      rightPct: typeof parsed.rightPct === 'number' ? parsed.rightPct : DEFAULT_CROP.rightPct,
      mirrorHorizontal: Boolean(parsed.mirrorHorizontal),
    };
  } catch {
    return DEFAULT_CROP;
  }
}

export function ZoomLiveStudio() {
  const previewVideoRef = useRef<HTMLVideoElement | null>(null);
  const croppedCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const meterCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const displayStreamRef = useRef<MediaStream | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const meterRafRef = useRef<number | null>(null);
  const previewRafRef = useRef<number | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const wsRef = useRef<WebSocket | null>(null);

  const isEmbeddedIframe =
    typeof window !== 'undefined' &&
    (() => {
      try {
        return window.self !== window.top;
      } catch {
        return true;
      }
    })();

  const [zoomAccount, setZoomAccount] = useState<string>(() => {
    try {
      const fromUrl = new URLSearchParams(window.location.search).get('zoomId');
      if (fromUrl) return fromUrl;
      return localStorage.getItem(ZOOM_ACCOUNT_STORAGE_KEY) || 'Koshal.chauhan@pw.live';
    } catch {
      return 'Koshal.chauhan@pw.live';
    }
  });
  const [zoomMeetingInput, setZoomMeetingInput] = useState<string>(() => {
    try {
      const fromUrl = new URLSearchParams(window.location.search).get('meeting');
      if (fromUrl) return fromUrl;
      return localStorage.getItem(ZOOM_MEETING_STORAGE_KEY) || '';
    } catch {
      return '';
    }
  });

  const [crop, setCrop] = useState<VideoCropConfig>(() => loadSavedCrop());
  const [monitorView, setMonitorView] = useState<'output' | 'crop-editor'>('output');

  const [isCapturing, setIsCapturing] = useState(false);
  const [hasDisplayAudio, setHasDisplayAudio] = useState(false);
  const [includeMic, setIncludeMic] = useState(false);
  const [hasMicActive, setHasMicActive] = useState(false);
  const [captureResolution, setCaptureResolution] = useState('');
  const [captureError, setCaptureError] = useState('');
  const [quality, setQuality] = useState<BroadcastQuality>('720p30');

  // Channel 1
  const [preset1, setPreset1] = useState<'primary' | 'backup' | 'custom'>('primary');
  const [customUrl1, setCustomUrl1] = useState('rtmps://a.rtmps.youtube.com:443/live2');
  const [key1, setKey1] = useState('');
  const [showKey1, setShowKey1] = useState(false);

  // Channel 2 (Simultaneous)
  const [preset2, setPreset2] = useState<'primary' | 'backup' | 'custom'>('primary');
  const [customUrl2, setCustomUrl2] = useState('rtmps://a.rtmps.youtube.com:443/live2');
  const [key2, setKey2] = useState('');
  const [showKey2, setShowKey2] = useState(false);

  const [liveStatus, setLiveStatus] = useState<ZoomLiveStatus | null>(null);
  const [streamError, setStreamError] = useState('');
  const [showLogs, setShowLogs] = useState(false);

  useEffect(() => {
    try {
      localStorage.setItem(ZOOM_ACCOUNT_STORAGE_KEY, zoomAccount);
      localStorage.setItem(ZOOM_MEETING_STORAGE_KEY, zoomMeetingInput);
      localStorage.setItem(ZOOM_CROP_STORAGE_KEY, JSON.stringify(crop));
    } catch {
      // ignore
    }
  }, [zoomAccount, zoomMeetingInput, crop]);

  const standaloneTabUrl = (() => {
    if (typeof window === 'undefined') return '#';
    const url = new URL(window.location.href);
    if (zoomAccount.trim()) url.searchParams.set('zoomId', zoomAccount.trim());
    if (zoomMeetingInput.trim()) url.searchParams.set('meeting', zoomMeetingInput.trim());
    return url.toString();
  })();

  // Render exact WYSIWYG cropped + un-mirrored YouTube output preview onto monitor canvas
  useEffect(() => {
    if (previewRafRef.current) {
      cancelAnimationFrame(previewRafRef.current);
      previewRafRef.current = null;
    }
    if (!isCapturing || monitorView !== 'output') return;

    const renderCropped = () => {
      const video = previewVideoRef.current;
      const canvas = croppedCanvasRef.current;
      if (video && canvas && video.videoWidth > 0 && video.videoHeight > 0) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          const vw = video.videoWidth;
          const vh = video.videoHeight;
          const sx = (crop.leftPct / 100) * vw;
          const sy = (crop.topPct / 100) * vh;
          const sw = Math.max(16, ((100 - crop.leftPct - crop.rightPct) / 100) * vw);
          const sh = Math.max(16, ((100 - crop.topPct - crop.bottomPct) / 100) * vh);

          ctx.fillStyle = '#000000';
          ctx.fillRect(0, 0, canvas.width, canvas.height);

          const scale = Math.min(canvas.width / sw, canvas.height / sh);
          const dw = sw * scale;
          const dh = sh * scale;
          const dx = (canvas.width - dw) / 2;
          const dy = (canvas.height - dh) / 2;

          ctx.save();
          if (crop.mirrorHorizontal) {
            ctx.translate(canvas.width, 0);
            ctx.scale(-1, 1);
            ctx.drawImage(video, sx, sy, sw, sh, canvas.width - dx - dw, dy, dw, dh);
          } else {
            ctx.drawImage(video, sx, sy, sw, sh, dx, dy, dw, dh);
          }
          ctx.restore();
        }
      }
      previewRafRef.current = requestAnimationFrame(renderCropped);
    };

    previewRafRef.current = requestAnimationFrame(renderCropped);
    return () => {
      if (previewRafRef.current) cancelAnimationFrame(previewRafRef.current);
    };
  }, [isCapturing, monitorView, crop]);

  const stopMeter = () => {
    if (meterRafRef.current) {
      cancelAnimationFrame(meterRafRef.current);
      meterRafRef.current = null;
    }
    analyserRef.current = null;
    const canvas = meterCanvasRef.current;
    if (canvas) {
      const ctx = canvas.getContext('2d');
      ctx?.clearRect(0, 0, canvas.width, canvas.height);
    }
  };

  const startMeterLoop = () => {
    const draw = () => {
      const canvas = meterCanvasRef.current;
      const analyser = analyserRef.current;
      if (!canvas || !analyser) return;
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

  const stopBroadcastOnly = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        // ignore
      }
    }
    mediaRecorderRef.current = null;

    if (wsRef.current) {
      try {
        if (wsRef.current.readyState === WebSocket.OPEN) {
          wsRef.current.send(JSON.stringify({ type: 'stop' }));
        }
        wsRef.current.close();
      } catch {
        // ignore
      }
    }
    wsRef.current = null;
  };

  const stopScreenCapture = () => {
    stopBroadcastOnly();
    stopMeter();
    displayStreamRef.current?.getTracks().forEach((t) => t.stop());
    displayStreamRef.current = null;
    micStreamRef.current?.getTracks().forEach((t) => t.stop());
    micStreamRef.current = null;
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    if (previewVideoRef.current) {
      previewVideoRef.current.srcObject = null;
    }
    setIsCapturing(false);
    setHasDisplayAudio(false);
    setHasMicActive(false);
    setCaptureResolution('');
  };

  useEffect(() => {
    return () => {
      stopScreenCapture();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const zoomJoinHref = (() => {
    const trimmed = zoomMeetingInput.trim();
    if (!trimmed) return 'https://app.zoom.us/wc/join';
    if (/^https?:\/\//i.test(trimmed)) return trimmed;
    const digits = trimmed.replace(/\s+/g, '');
    if (/^\d{6,14}$/.test(digits)) return `https://zoom.us/j/${digits}`;
    return 'https://app.zoom.us/wc/join';
  })();

  const setupAudioPreviewPipeline = (
    displayStream: MediaStream,
    micStream: MediaStream | null
  ) => {
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => {});
    }
    // Use native OS sample rate so display capture audio never mismatches Windows/Mac audio drivers
    const audioCtx = new AudioContext();
    audioCtxRef.current = audioCtx;
    if (audioCtx.state === 'suspended') {
      void audioCtx.resume().catch(() => {});
    }
    const analyser = audioCtx.createAnalyser();
    analyser.fftSize = 64;
    analyserRef.current = analyser;

    // Pull audio graph without producing local speaker echo
    const zeroGain = audioCtx.createGain();
    zeroGain.gain.value = 0;
    analyser.connect(zeroGain);
    zeroGain.connect(audioCtx.destination);

    if (displayStream.getAudioTracks().length > 0) {
      const sysSrc = audioCtx.createMediaStreamSource(
        new MediaStream([displayStream.getAudioTracks()[0]])
      );
      sysSrc.connect(analyser);
    }
    if (micStream && micStream.getAudioTracks().length > 0) {
      const micSrc = audioCtx.createMediaStreamSource(
        new MediaStream([micStream.getAudioTracks()[0]])
      );
      micSrc.connect(analyser);
    }
    startMeterLoop();
  };

  const startScreenCapture = async () => {
    setCaptureError('');
    if (!navigator.mediaDevices?.getDisplayMedia) {
      setCaptureError(
        'Screen capture API is unavailable in this browser. Open VaniStream directly in desktop Chrome or Edge.'
      );
      return;
    }

    stopScreenCapture();

    try {
      const displayConstraints = {
        video: {
          width: { ideal: quality === '1080p30' ? 1920 : 1280 },
          height: { ideal: quality === '1080p30' ? 1080 : 720 },
          frameRate: { ideal: 30, max: 30 },
        },
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
          suppressLocalAudioPlayback: false,
        },
        systemAudio: 'include',
        windowAudio: 'system',
        surfaceSwitching: 'include',
      } as DisplayMediaStreamOptions;

      let displayStream: MediaStream;
      try {
        displayStream = await navigator.mediaDevices.getDisplayMedia(displayConstraints);
      } catch (constraintErr) {
        const name = constraintErr instanceof Error ? constraintErr.name : '';
        if (name === 'OverconstrainedError' || name === 'TypeError') {
          displayStream = await navigator.mediaDevices.getDisplayMedia({
            video: { frameRate: { ideal: 30 } },
            audio: true,
          });
        } else {
          throw constraintErr;
        }
      }
      displayStreamRef.current = displayStream;

      const videoTrack = displayStream.getVideoTracks()[0];
      if (!videoTrack) {
        throw new Error('No screen video track selected.');
      }

      // Hint display track cleanly for 30fps capture when supported
      void videoTrack.applyConstraints({ frameRate: { ideal: 30, max: 30 } }).catch(() => {});

      const settings = videoTrack.getSettings();
      if (settings.width && settings.height) {
        setCaptureResolution(`${settings.width}×${settings.height}`);
      }
      setHasDisplayAudio(displayStream.getAudioTracks().length > 0);

      videoTrack.onended = () => {
        stopScreenCapture();
      };

      let activeMic: MediaStream | null = null;
      if (includeMic && navigator.mediaDevices.getUserMedia) {
        try {
          activeMic = await navigator.mediaDevices.getUserMedia({
            audio: {
              echoCancellation: true,
              noiseSuppression: true,
              autoGainControl: true,
            },
          });
          micStreamRef.current = activeMic;
          setHasMicActive(activeMic.getAudioTracks().length > 0);
        } catch {
          setHasMicActive(false);
        }
      }

      setupAudioPreviewPipeline(displayStream, activeMic);

      if (previewVideoRef.current) {
        previewVideoRef.current.srcObject = displayStream;
        void previewVideoRef.current.play().catch(() => {});
      }
      setIsCapturing(true);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (
        /permissions policy|disallowed/i.test(msg) ||
        (isEmbeddedIframe && /NotAllowedError|denied/i.test(msg))
      ) {
        setCaptureError(
          'Browser blocks screen sharing inside the embedded AI Studio preview frame. Click "Open Studio in Full Tab" above to run VaniStream in its own browser tab.'
        );
      } else if (/Permission denied|cancelled/i.test(msg)) {
        setCaptureError(
          'Screen selection was cancelled. Click Share Zoom Screen & Audio again and choose your Zoom window.'
        );
      } else {
        setCaptureError(msg || 'Failed to start Zoom screen capture.');
      }
    }
  };

  const resolveUrl = (preset: 'primary' | 'backup' | 'custom', custom: string) =>
    preset === 'primary'
      ? 'rtmps://a.rtmps.youtube.com:443/live2'
      : preset === 'backup'
      ? 'rtmps://b.rtmps.youtube.com:443/live2?backup=1'
      : custom.trim();

  const isStreaming =
    liveStatus?.state === 'live' || liveStatus?.state === 'connecting';

  const activeKeyCount = [key1.trim(), key2.trim()].filter(Boolean).length;

  const handleGoLive = (e: React.FormEvent) => {
    e.preventDefault();
    setStreamError('');

    if (!isCapturing || !displayStreamRef.current) {
      setStreamError('Share your Zoom window first.');
      return;
    }

    const targets: RtmpTargetConfig[] = [];
    if (key1.trim()) {
      targets.push({
        label: 'YouTube Channel 1',
        rtmpUrl: resolveUrl(preset1, customUrl1),
        streamKey: key1.trim(),
      });
    }
    if (key2.trim()) {
      targets.push({
        label: 'YouTube Channel 2',
        rtmpUrl: resolveUrl(preset2, customUrl2),
        streamKey: key2.trim(),
      });
    }

    if (targets.length === 0) {
      setStreamError('Enter Stream Key 1 (and Stream Key 2 to broadcast on both YouTube channels).');
      return;
    }

    stopBroadcastOnly();

    const displayAudioTracks = displayStreamRef.current.getAudioTracks();
    const micAudioTracks = micStreamRef.current?.getAudioTracks() || [];

    let outAudioTracks: MediaStreamTrack[];
    if (displayAudioTracks.length > 0 && micAudioTracks.length === 0) {
      // Pass Zoom/system audio track directly without Web Audio re-routing so Chrome never drops display audio
      outAudioTracks = [displayAudioTracks[0]];
    } else if (displayAudioTracks.length === 0 && micAudioTracks.length > 0) {
      outAudioTracks = [micAudioTracks[0]];
    } else {
      const audioCtx = audioCtxRef.current || new AudioContext();
      audioCtxRef.current = audioCtx;
      if (audioCtx.state === 'suspended') {
        void audioCtx.resume();
      }
      const dest = audioCtx.createMediaStreamDestination();

      const silentOsc = audioCtx.createOscillator();
      const silentGain = audioCtx.createGain();
      silentGain.gain.value = 0.00001;
      silentOsc.connect(silentGain);
      silentGain.connect(dest);
      silentOsc.start();

      if (displayAudioTracks.length > 0) {
        const sysSrc = audioCtx.createMediaStreamSource(new MediaStream([displayAudioTracks[0]]));
        sysSrc.connect(dest);
      }

      if (micAudioTracks.length > 0) {
        const micSrc = audioCtx.createMediaStreamSource(new MediaStream([micAudioTracks[0]]));
        micSrc.connect(dest);
      }

      outAudioTracks = dest.stream.getAudioTracks();
    }

    const mixedStream = new MediaStream([
      ...displayStreamRef.current.getVideoTracks(),
      ...outAudioTracks,
    ]);

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${proto}//${window.location.host}/ws/live-screen`);
    wsRef.current = ws;

    ws.onopen = () => {
      ws.send(
        JSON.stringify({
          type: 'start',
          zoomId: zoomAccount.trim() || 'Zoom Live Class',
          quality,
          crop,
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

      const recorder = new MediaRecorder(mixedStream, {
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
        } else if (payload.type === 'error' && payload.error) {
          setStreamError(payload.error);
          stopBroadcastOnly();
        }
      } catch {
        // ignore parse errors
      }
    };

    ws.onerror = () => {
      setStreamError('Live WebSocket connection interrupted.');
    };
  };

  const updateCropEdge = (
    edge: 'topPct' | 'bottomPct' | 'leftPct' | 'rightPct',
    val: number
  ) => {
    setCrop((prev) => {
      const next = { ...prev, [edge]: val };
      if (next.topPct + next.bottomPct > 75) {
        if (edge === 'topPct') next.bottomPct = 75 - next.topPct;
        else next.topPct = 75 - next.bottomPct;
      }
      if (next.leftPct + next.rightPct > 75) {
        if (edge === 'leftPct') next.rightPct = 75 - next.leftPct;
        else next.leftPct = 75 - next.rightPct;
      }
      return next;
    });
  };

  const formatElapsed = (sec: number) => {
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Left 8 Cols: Zoom Launch, Video Cropper & Screen Capture Preview */}
      <div id="zoom-capture" className="lg:col-span-8 space-y-6">
        <section className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h1 className="font-display text-xl sm:text-2xl font-bold text-slate-900 tracking-tight text-balance">
                Zoom Participant Video → 2× YouTube Live (30fps)
              </h1>
              <p className="text-xs sm:text-sm text-slate-600">
                Share your Zoom window, auto-crop top & bottom Zoom toolbars, and stream only the clean participant video + audio to 2 YouTube channels at 30fps.
              </p>
            </div>
            <a
              href={zoomJoinHref}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto"
            >
              <Video className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Join in Zoom</span>
              <ExternalLink className="w-3 h-3" aria-hidden="true" />
            </a>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label
                htmlFor="zoom-account"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Zoom Host / ID
              </label>
              <input
                id="zoom-account"
                type="text"
                value={zoomAccount}
                onChange={(e) => setZoomAccount(e.target.value)}
                placeholder="Koshal.chauhan@pw.live"
                className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500"
              />
            </div>

            <div>
              <label
                htmlFor="zoom-meeting-link"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Zoom Meeting ID / Link (optional)
              </label>
              <input
                id="zoom-meeting-link"
                type="text"
                value={zoomMeetingInput}
                onChange={(e) => setZoomMeetingInput(e.target.value)}
                placeholder="e.g. 731 4344 3162"
                className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500"
              />
            </div>

            <div>
              <label
                htmlFor="broadcast-quality"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                YouTube Output (Locked 30fps)
              </label>
              <select
                id="broadcast-quality"
                value={quality}
                disabled={isStreaming}
                onChange={(e) => setQuality(e.target.value as BroadcastQuality)}
                className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500 disabled:bg-slate-50"
              >
                <option value="720p30">720p HD · 30fps (3.5 Mbps · Smooth)</option>
                <option value="1080p30">1080p Full HD · 30fps (4.5 Mbps)</option>
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex flex-wrap items-center gap-3">
              {!isCapturing ? (
                <button
                  type="button"
                  onClick={() => void startScreenCapture()}
                  className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Monitor className="w-4 h-4" aria-hidden="true" />
                  <span>Share Zoom Window & Audio</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={stopScreenCapture}
                  className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                >
                  <MonitorOff className="w-4 h-4" aria-hidden="true" />
                  <span>Stop Screen Share</span>
                </button>
              )}

              <button
                type="button"
                disabled={isCapturing}
                onClick={() => setIncludeMic((m) => !m)}
                className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50 ${
                  includeMic
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                    : 'border-slate-200 bg-white text-slate-600'
                }`}
              >
                {includeMic ? (
                  <Mic className="w-3.5 h-3.5" aria-hidden="true" />
                ) : (
                  <MicOff className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                <span>{includeMic ? 'Include My Mic ON' : 'Include My Mic OFF'}</span>
              </button>
            </div>

            {isCapturing && (
              <div className="text-xs text-slate-600 flex items-center gap-3">
                {captureResolution && (
                  <span className="font-mono tabular-nums text-slate-800 font-medium">
                    {captureResolution}
                  </span>
                )}
                <span
                  className={
                    hasDisplayAudio ? 'text-emerald-700 font-medium' : 'text-red-700 font-semibold'
                  }
                >
                  {hasDisplayAudio
                    ? 'Zoom Participant Audio Active'
                    : hasMicActive
                    ? 'Mic Only · Zoom System Audio Missing'
                    : 'No Zoom Audio Captured'}
                </span>
              </div>
            )}
          </div>

          {isCapturing && !hasDisplayAudio && (
            <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg flex items-start gap-2 text-xs text-amber-950">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" aria-hidden="true" />
              <div className="space-y-1">
                <div className="font-semibold">
                  Zoom participant voice was not captured by the browser picker.
                </div>
                <p>
                  In Chrome/Edge, sharing a desktop <strong>Window</strong> does not carry system audio. To stream Zoom participant voices cleanly: choose <strong>Entire Screen</strong> + turn ON <strong>Also share system audio</strong> (and click <strong>Join Audio</strong> inside Zoom), OR click <strong>Join in Zoom</strong> → join in a <strong>Chrome Tab</strong> and share that tab with <strong>Also share tab audio</strong> enabled.
                </p>
              </div>
            </div>
          )}

          {isEmbeddedIframe && (
            <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-amber-900">
              <div className="flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" aria-hidden="true" />
                <span>
                  Screen sharing is restricted inside the embedded preview frame. Open VaniStream in a standalone browser tab to capture your full Zoom window & audio.
                </span>
              </div>
              <a
                href={standaloneTabUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <span>Open Studio in Full Tab</span>
                <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
              </a>
            </div>
          )}

          {captureError && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-lg flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-red-700">
              <div className="flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{captureError}</span>
              </div>
              {isEmbeddedIframe && (
                <a
                  href={standaloneTabUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-md whitespace-nowrap shrink-0"
                >
                  <span>Open Full Tab</span>
                  <ExternalLink className="w-3 h-3" aria-hidden="true" />
                </a>
              )}
            </div>
          )}
        </section>

        {/* Live 16:9 Monitor + Interactive Zoom Bar Cropper */}
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Clean YouTube Output & Bar Cropper
              </h2>
              <p className="text-xs text-slate-500">
                Top Zoom bar & bottom icons are trimmed out before streaming at 30fps
              </p>
            </div>

            <div className="flex items-center gap-3">
              <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                <button
                  type="button"
                  onClick={() => setMonitorView('output')}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                    monitorView === 'output'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  YouTube Output
                </button>
                <button
                  type="button"
                  onClick={() => setMonitorView('crop-editor')}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                    monitorView === 'crop-editor'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Adjust Crop Frame
                </button>
              </div>

              {isCapturing && (
                <div className="flex items-center gap-1.5 px-2.5 py-1 bg-slate-100 rounded-md">
                  <Volume2 className="w-3.5 h-3.5 text-slate-600" aria-hidden="true" />
                  <canvas
                    ref={meterCanvasRef}
                    width={64}
                    height={16}
                    aria-label="Live audio level meter"
                  />
                </div>
              )}

              {isStreaming && (
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-600">
                  <span className="w-2 h-2 rounded-full bg-red-600 animate-pulse" />
                  Live ×{liveStatus?.targetCount || 1}
                </span>
              )}
            </div>
          </div>

          <div className="relative aspect-video bg-slate-950 flex items-center justify-center overflow-hidden">
            {/* Hidden or raw source video depending on selected monitor view */}
            <video
              ref={previewVideoRef}
              muted
              autoPlay
              playsInline
              className={
                isCapturing && monitorView === 'crop-editor'
                  ? 'w-full h-full object-contain'
                  : 'hidden'
              }
            />

            {/* Exact cropped & un-mirrored 16:9 YouTube output canvas */}
            <canvas
              ref={croppedCanvasRef}
              width={1280}
              height={720}
              className={
                isCapturing && monitorView === 'output'
                  ? 'w-full h-full object-contain'
                  : 'hidden'
              }
            />

            {/* Visual crop overlay guides when in Crop Frame editor */}
            {isCapturing && monitorView === 'crop-editor' && (
              <div className="absolute inset-0 pointer-events-none">
                <div
                  className="absolute inset-x-0 top-0 bg-black/65"
                  style={{ height: `${crop.topPct}%` }}
                />
                <div
                  className="absolute inset-x-0 bottom-0 bg-black/65"
                  style={{ height: `${crop.bottomPct}%` }}
                />
                <div
                  className="absolute left-0 bg-black/65"
                  style={{
                    top: `${crop.topPct}%`,
                    bottom: `${crop.bottomPct}%`,
                    width: `${crop.leftPct}%`,
                  }}
                />
                <div
                  className="absolute right-0 bg-black/65"
                  style={{
                    top: `${crop.topPct}%`,
                    bottom: `${crop.bottomPct}%`,
                    width: `${crop.rightPct}%`,
                  }}
                />
                <div
                  className="absolute border-2 border-emerald-400"
                  style={{
                    top: `${crop.topPct}%`,
                    bottom: `${crop.bottomPct}%`,
                    left: `${crop.leftPct}%`,
                    right: `${crop.rightPct}%`,
                  }}
                />
              </div>
            )}

            {!isCapturing && (
              <div className="max-w-md text-center px-6 py-8 space-y-2">
                <Monitor className="w-10 h-10 text-slate-500 mx-auto" aria-hidden="true" />
                <div className="text-sm font-semibold text-slate-200">
                  Ready to Capture Clean Zoom Participant Video
                </div>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Click <strong className="text-slate-200">Share Zoom Window & Audio</strong> above. Top Zoom bar & bottom icons are cropped out automatically so YouTube viewers see only the clean lecture/participant video at 30fps.
                </p>
              </div>
            )}
          </div>

          {/* Crop Presets, Sliders & Un-mirror Controls */}
          <div className="p-4 border-t border-slate-200 bg-slate-50/70 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 mr-1">
                  <Crop className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                  <span>Trim Presets:</span>
                </span>
                <button
                  type="button"
                  disabled={isStreaming}
                  onClick={() =>
                    setCrop((prev) => ({
                      ...prev,
                      topPct: 17,
                      bottomPct: 22,
                      leftPct: 4,
                      rightPct: 3,
                    }))
                  }
                  className="px-2.5 py-1 text-xs font-medium bg-white border border-slate-300 hover:bg-slate-100 rounded-md text-slate-800 cursor-pointer disabled:opacity-50"
                >
                  Zoom Window (Hide Top & Bottom Bars)
                </button>
                <button
                  type="button"
                  disabled={isStreaming}
                  onClick={() =>
                    setCrop((prev) => ({
                      ...prev,
                      topPct: 6,
                      bottomPct: 11,
                      leftPct: 0,
                      rightPct: 0,
                    }))
                  }
                  className="px-2.5 py-1 text-xs font-medium bg-white border border-slate-300 hover:bg-slate-100 rounded-md text-slate-800 cursor-pointer disabled:opacity-50"
                >
                  Maximized Zoom (Toolbars Only)
                </button>
                <button
                  type="button"
                  disabled={isStreaming}
                  onClick={() =>
                    setCrop((prev) => ({
                      ...prev,
                      topPct: 0,
                      bottomPct: 0,
                      leftPct: 0,
                      rightPct: 0,
                    }))
                  }
                  className="px-2.5 py-1 text-xs font-medium bg-white border border-slate-300 hover:bg-slate-100 rounded-md text-slate-800 cursor-pointer disabled:opacity-50"
                >
                  Full Uncropped
                </button>
              </div>

              <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={crop.mirrorHorizontal}
                  disabled={isStreaming}
                  onChange={(e) =>
                    setCrop((prev) => ({ ...prev, mirrorHorizontal: e.target.checked }))
                  }
                  className="rounded border-slate-300 accent-red-600"
                />
                <FlipHorizontal2 className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                <span>Un-mirror Video</span>
              </label>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <label className="space-y-1">
                <div className="flex justify-between text-slate-600">
                  <span>Trim Top</span>
                  <span className="font-mono tabular-nums font-medium">{crop.topPct}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={40}
                  value={crop.topPct}
                  disabled={isStreaming}
                  onChange={(e) => updateCropEdge('topPct', Number(e.target.value))}
                  className="w-full accent-red-600"
                />
              </label>

              <label className="space-y-1">
                <div className="flex justify-between text-slate-600">
                  <span>Trim Bottom</span>
                  <span className="font-mono tabular-nums font-medium">{crop.bottomPct}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={40}
                  value={crop.bottomPct}
                  disabled={isStreaming}
                  onChange={(e) => updateCropEdge('bottomPct', Number(e.target.value))}
                  className="w-full accent-red-600"
                />
              </label>

              <label className="space-y-1">
                <div className="flex justify-between text-slate-600">
                  <span>Trim Left</span>
                  <span className="font-mono tabular-nums font-medium">{crop.leftPct}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={35}
                  value={crop.leftPct}
                  disabled={isStreaming}
                  onChange={(e) => updateCropEdge('leftPct', Number(e.target.value))}
                  className="w-full accent-red-600"
                />
              </label>

              <label className="space-y-1">
                <div className="flex justify-between text-slate-600">
                  <span>Trim Right</span>
                  <span className="font-mono tabular-nums font-medium">{crop.rightPct}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={35}
                  value={crop.rightPct}
                  disabled={isStreaming}
                  onChange={(e) => updateCropEdge('rightPct', Number(e.target.value))}
                  className="w-full accent-red-600"
                />
              </label>
            </div>
          </div>
        </section>
      </div>

      {/* Right 4 Cols: Dual YouTube Live Broadcast Controls */}
      <div id="youtube-dual" className="lg:col-span-4 space-y-6">
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200">
            <h2 className="text-sm font-semibold text-slate-900">
              2× YouTube Live Broadcast
            </h2>
            <p className="text-xs text-slate-500">
              Stream clean cropped 30fps video & audio to 2 YouTube channels at once
            </p>
          </div>

          <form onSubmit={handleGoLive} className="p-4 space-y-4">
            {/* YouTube Channel 1 */}
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg space-y-2.5">
              <div className="text-xs font-semibold text-slate-800">
                YouTube Channel 1
              </div>

              <select
                value={preset1}
                disabled={isStreaming}
                onChange={(e) =>
                  setPreset1(e.target.value as 'primary' | 'backup' | 'custom')
                }
                className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-red-500"
              >
                <option value="primary">YouTube Primary RTMPS (Port 443)</option>
                <option value="backup">YouTube Backup RTMPS (Port 443)</option>
                <option value="custom">Custom RTMPS / RTMP URL</option>
              </select>

              {preset1 === 'custom' && (
                <input
                  type="text"
                  value={customUrl1}
                  disabled={isStreaming}
                  onChange={(e) => setCustomUrl1(e.target.value)}
                  className="w-full px-2.5 py-1.5 font-mono text-xs bg-white border border-slate-300 rounded-md"
                />
              )}

              <div className="relative">
                <input
                  type={showKey1 ? 'text' : 'password'}
                  value={key1}
                  disabled={isStreaming}
                  onChange={(e) => setKey1(e.target.value)}
                  placeholder="YouTube Stream Key 1"
                  autoComplete="off"
                  className="w-full pl-3 pr-9 py-2 font-mono text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-red-500"
                />
                <button
                  type="button"
                  onClick={() => setShowKey1((s) => !s)}
                  aria-label="Toggle Channel 1 Stream Key"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  {showKey1 ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {/* YouTube Channel 2 */}
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg space-y-2.5">
              <div className="text-xs font-semibold text-slate-800">
                YouTube Channel 2 (Simultaneous)
              </div>

              <select
                value={preset2}
                disabled={isStreaming}
                onChange={(e) =>
                  setPreset2(e.target.value as 'primary' | 'backup' | 'custom')
                }
                className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-red-500"
              >
                <option value="primary">YouTube Primary RTMPS (Port 443)</option>
                <option value="backup">YouTube Backup RTMPS (Port 443)</option>
                <option value="custom">Custom RTMPS / RTMP URL</option>
              </select>

              {preset2 === 'custom' && (
                <input
                  type="text"
                  value={customUrl2}
                  disabled={isStreaming}
                  onChange={(e) => setCustomUrl2(e.target.value)}
                  className="w-full px-2.5 py-1.5 font-mono text-xs bg-white border border-slate-300 rounded-md"
                />
              )}

              <div className="relative">
                <input
                  type={showKey2 ? 'text' : 'password'}
                  value={key2}
                  disabled={isStreaming}
                  onChange={(e) => setKey2(e.target.value)}
                  placeholder="YouTube Stream Key 2"
                  autoComplete="off"
                  className="w-full pl-3 pr-9 py-2 font-mono text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-red-500"
                />
                <button
                  type="button"
                  onClick={() => setShowKey2((s) => !s)}
                  aria-label="Toggle Channel 2 Stream Key"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  {showKey2 ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {isStreaming ? (
              <button
                type="button"
                onClick={stopBroadcastOnly}
                className="w-full py-2.5 px-4 inline-flex items-center justify-center gap-2 text-sm font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
              >
                <Square className="w-4 h-4 fill-current" aria-hidden="true" />
                <span>Stop YouTube Broadcast</span>
              </button>
            ) : (
              <button
                type="submit"
                disabled={!isCapturing || activeKeyCount === 0}
                className="w-full py-2.5 px-4 inline-flex items-center justify-center gap-2 text-sm font-semibold text-white bg-red-600 hover:bg-red-700 disabled:bg-slate-200 disabled:text-slate-500 rounded-lg transition-colors cursor-pointer"
              >
                <Radio className="w-4 h-4" aria-hidden="true" />
                <span>
                  {!isCapturing
                    ? 'Share Zoom Window First'
                    : activeKeyCount === 0
                    ? 'Enter YouTube Stream Key(s)'
                    : activeKeyCount === 2
                    ? 'Go Live on 2 YouTube Channels (30fps)'
                    : 'Go Live on YouTube (30fps)'}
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
      </div>
    </div>
  );
}

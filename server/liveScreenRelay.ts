import { ChildProcess, spawn } from 'child_process';
import crypto from 'crypto';
import { WebSocket, WebSocketServer } from 'ws';
import type {
  BroadcastQuality,
  RtmpTargetConfig,
  VideoCropConfig,
  ZoomLiveStatus,
} from '../src/types.ts';

interface LiveRelaySession {
  streamId: string;
  proc: ChildProcess;
  keys: string[];
  status: ZoomLiveStatus;
  ws: WebSocket;
}

const activeRelays = new Map<string, LiveRelaySession>();

function maskKeys(text: string, keys: string[]): string {
  let out = text;
  for (const k of keys) {
    if (k) out = out.split(k).join('****');
  }
  return out;
}

function normalizeYouTubeRtmpUrl(rtmpUrl: string): string {
  let clean = rtmpUrl.trim().replace(/\/+$/, '');
  if (!/^rtmps?:\/\//i.test(clean)) {
    throw new Error('RTMP Ingest URL must start with rtmp:// or rtmps://');
  }
  // Cloud containers block outbound port 1935; automatically upgrade YouTube RTMP -> RTMPS (port 443)
  if (/^rtmp:\/\/a\.rtmp\.youtube\.com/i.test(clean)) {
    clean = clean.replace(
      /^rtmp:\/\/a\.rtmp\.youtube\.com(?::\d+)?/i,
      'rtmps://a.rtmps.youtube.com:443'
    );
  } else if (/^rtmp:\/\/b\.rtmp\.youtube\.com/i.test(clean)) {
    clean = clean.replace(
      /^rtmp:\/\/b\.rtmp\.youtube\.com(?::\d+)?/i,
      'rtmps://b.rtmps.youtube.com:443'
    );
  }
  return clean;
}

function stripProxyEnv(): NodeJS.ProcessEnv {
  const ffmpegEnv: NodeJS.ProcessEnv = { ...process.env };
  delete ffmpegEnv.http_proxy;
  delete ffmpegEnv.https_proxy;
  delete ffmpegEnv.HTTP_PROXY;
  delete ffmpegEnv.HTTPS_PROXY;
  delete ffmpegEnv.all_proxy;
  delete ffmpegEnv.ALL_PROXY;
  return ffmpegEnv;
}

function sanitizeCrop(crop?: Partial<VideoCropConfig>): VideoCropConfig {
  const clamp = (n: unknown, min: number, max: number) => {
    const num = Number(n);
    if (!Number.isFinite(num)) return 0;
    return Math.min(max, Math.max(min, Math.round(num)));
  };
  let topPct = clamp(crop?.topPct, 0, 45);
  let bottomPct = clamp(crop?.bottomPct, 0, 45);
  let leftPct = clamp(crop?.leftPct, 0, 45);
  let rightPct = clamp(crop?.rightPct, 0, 45);

  if (topPct + bottomPct > 75) {
    bottomPct = 75 - topPct;
  }
  if (leftPct + rightPct > 75) {
    rightPct = 75 - leftPct;
  }

  return {
    topPct,
    bottomPct,
    leftPct,
    rightPct,
    mirrorHorizontal: Boolean(crop?.mirrorHorizontal),
  };
}

function sendStatus(session: LiveRelaySession) {
  const snapshot: ZoomLiveStatus = {
    ...session.status,
    elapsedSec:
      session.status.startedAt && session.status.state === 'live'
        ? Math.floor((Date.now() - session.status.startedAt) / 1000)
        : session.status.elapsedSec,
    logs: [...session.status.logs],
  };
  if (session.ws.readyState === WebSocket.OPEN) {
    session.ws.send(JSON.stringify({ type: 'status', status: snapshot }));
  }
}

function cleanupSession(session: LiveRelaySession, reason?: string) {
  if (session.status.state !== 'error' && session.status.state !== 'stopped') {
    session.status.state = 'stopped';
  }
  try {
    if (session.proc.stdin && !session.proc.stdin.destroyed) {
      session.proc.stdin.end();
    }
  } catch {
    // ignore
  }
  try {
    session.proc.kill('SIGTERM');
    setTimeout(() => {
      if (!session.proc.killed) {
        session.proc.kill('SIGKILL');
      }
    }, 1500);
  } catch {
    // ignore
  }
  if (reason) {
    session.status.logs.push(reason);
  }
  sendStatus(session);
  activeRelays.delete(session.streamId);
}

export function stopAllLiveRelays() {
  for (const session of activeRelays.values()) {
    cleanupSession(session, 'Server shutting down.');
  }
}

export function createLiveScreenWebSocketServer(): WebSocketServer {
  const wss = new WebSocketServer({ noServer: true });

  wss.on('connection', (ws) => {
    let currentSession: LiveRelaySession | null = null;

    ws.on('message', (data, isBinary) => {
      if (isBinary) {
        if (currentSession && currentSession.proc.stdin && currentSession.proc.stdin.writable) {
          const buf = Buffer.isBuffer(data) ? data : Buffer.from(data as ArrayBuffer);
          try {
            currentSession.proc.stdin.write(buf);
          } catch {
            // exit handler captures disconnect error
          }
        }
        return;
      }

      let msg: {
        type?: string;
        zoomId?: string;
        quality?: BroadcastQuality;
        crop?: Partial<VideoCropConfig>;
        targets?: RtmpTargetConfig[];
      };
      try {
        msg = JSON.parse(data.toString('utf8'));
      } catch {
        return;
      }

      if (msg.type === 'start') {
        if (currentSession) {
          cleanupSession(currentSession, 'Replaced by new broadcast session.');
          currentSession = null;
        }

        try {
          const validTargets: Array<{
            label: string;
            cleanUrl: string;
            key: string;
            fullTarget: string;
          }> = [];

          for (const t of msg.targets || []) {
            const key = t.streamKey?.trim() || '';
            if (!key) continue;
            const cleanUrl = normalizeYouTubeRtmpUrl(
              t.rtmpUrl || 'rtmps://a.rtmps.youtube.com:443/live2'
            );
            validTargets.push({
              label: t.label || `YouTube ${validTargets.length + 1}`,
              cleanUrl,
              key,
              fullTarget: `${cleanUrl}/${key}`,
            });
          }

          if (validTargets.length === 0) {
            ws.send(
              JSON.stringify({
                type: 'error',
                error: 'Enter at least 1 YouTube Stream Key to start streaming.',
              })
            );
            return;
          }

          if (validTargets.length > 4) {
            validTargets.length = 4;
          }

          const streamId = crypto.randomBytes(5).toString('hex');
          const zoomLabel = (msg.zoomId || 'Zoom Meeting').trim();
          const quality: BroadcastQuality = msg.quality === '1080p30' ? '1080p30' : '720p30';
          const is1080 = quality === '1080p30';
          const targetW = is1080 ? 1920 : 1280;
          const targetH = is1080 ? 1080 : 720;

          const crop = sanitizeCrop(msg.crop);
          const vfParts: string[] = [];

          if (
            crop.topPct > 0 ||
            crop.bottomPct > 0 ||
            crop.leftPct > 0 ||
            crop.rightPct > 0
          ) {
            const wFrac = ((100 - crop.leftPct - crop.rightPct) / 100).toFixed(4);
            const hFrac = ((100 - crop.topPct - crop.bottomPct) / 100).toFixed(4);
            const xFrac = (crop.leftPct / 100).toFixed(4);
            const yFrac = (crop.topPct / 100).toFixed(4);
            vfParts.push(`crop=iw*${wFrac}:ih*${hFrac}:iw*${xFrac}:ih*${yFrac}`);
          }

          if (crop.mirrorHorizontal) {
            vfParts.push('hflip');
          }

          // Lock constant 30fps CFR + 16:9 HD frame with 1:1 square pixels
          vfParts.push('fps=30');
          vfParts.push(
            `scale=${targetW}:${targetH}:force_original_aspect_ratio=decrease,pad=${targetW}:${targetH}:(ow-iw)/2:(oh-ih)/2:black,setsar=1`
          );

          const vf = vfParts.join(',');

          const args: string[] = [
            '-fflags',
            '+genpts+nobuffer',
            '-flags',
            'low_delay',
            '-f',
            'webm',
            '-i',
            'pipe:0',
            '-vf',
            vf,
            '-c:v',
            'libx264',
            '-preset',
            is1080 || validTargets.length >= 3 ? 'ultrafast' : 'veryfast',
            '-tune',
            'zerolatency',
            '-b:v',
            is1080 ? '4500k' : '3200k',
            '-maxrate',
            is1080 ? '4500k' : '3200k',
            '-bufsize',
            is1080 ? '9000k' : '6400k',
            '-pix_fmt',
            'yuv420p',
            '-r',
            '30',
            '-g',
            '60',
            '-af',
            'aresample=async=1:first_pts=0,volume=1.15',
            '-c:a',
            'aac',
            '-b:a',
            '160k',
            '-ar',
            '48000',
            '-ac',
            '2',
          ];

          if (validTargets.length === 1) {
            args.push('-f', 'flv', validTargets[0].fullTarget);
          } else {
            const teeStr = validTargets
              .map((t) => `[f=flv:onfail=ignore]${t.fullTarget}`)
              .join('|');
            args.push('-flags', '+global_header', '-f', 'tee', '-map', '0:v', '-map', '0:a', teeStr);
          }

          const proc = spawn('ffmpeg', args, {
            stdio: ['pipe', 'pipe', 'pipe'],
            env: stripProxyEnv(),
          });
          proc.stdin.on('error', () => {
            // prevent unhandled EPIPE
          });

          const keys = validTargets.map((t) => t.key);
          const session: LiveRelaySession = {
            streamId,
            proc,
            keys,
            ws,
            status: {
              streamId,
              state: 'connecting',
              zoomId: zoomLabel,
              quality,
              targetCount: validTargets.length,
              targetLabels: validTargets.map((t) => t.label),
              startedAt: Date.now(),
              elapsedSec: 0,
              fps: 0,
              bitrate: '0 kbps',
              speed: '0.0x',
              logs: [
                ...validTargets.map(
                  (t) => `Connecting ${t.label} RTMPS (${t.cleanUrl}/****) at 30fps...`
                ),
                `Crop: T${crop.topPct}% B${crop.bottomPct}% L${crop.leftPct}% R${crop.rightPct}%${crop.mirrorHorizontal ? ' · Un-mirrored' : ''}`,
              ],
            },
          };

          currentSession = session;
          activeRelays.set(streamId, session);
          sendStatus(session);

          proc.stderr.on('data', (chunk: Buffer) => {
            const text = chunk.toString('utf8');
            const lines = text.split(/[\r\n]+/);
            for (const rawLine of lines) {
              if (!rawLine.trim()) continue;
              if (rawLine.includes('frame=') && rawLine.includes('fps=')) {
                session.status.state = 'live';
                const fpsMatch = rawLine.match(/fps=\s*([\d.]+)/);
                const bitrateMatch = rawLine.match(/bitrate=\s*([^\s]+)/);
                const speedMatch = rawLine.match(/speed=\s*([^\s]+)/);
                if (fpsMatch) session.status.fps = Number(fpsMatch[1]);
                if (bitrateMatch) session.status.bitrate = bitrateMatch[1];
                if (speedMatch) session.status.speed = speedMatch[1];
                sendStatus(session);
              } else {
                const clean = maskKeys(rawLine.trim(), keys);
                session.status.logs.push(clean);
                if (session.status.logs.length > 35) session.status.logs.shift();
                if (/Error in the pull function|Input\/output error/i.test(rawLine)) {
                  session.status.lastError =
                    'YouTube closed an RTMPS connection. Check that Stream Key 1 / Key 2 are active in YouTube Studio → Go Live.';
                } else if (/error|refused|failed|invalid|broken pipe/i.test(rawLine)) {
                  session.status.lastError = clean;
                }
                sendStatus(session);
              }
            }
          });

          proc.on('exit', (code, signal) => {
            if (session.status.state !== 'stopped') {
              session.status.state = code === 0 ? 'stopped' : 'error';
              if (code !== 0 && !session.status.lastError) {
                session.status.lastError = `Live encoder stopped (${signal || `code ${code}`}).`;
              }
            }
            sendStatus(session);
            activeRelays.delete(streamId);
          });
        } catch (err) {
          ws.send(
            JSON.stringify({
              type: 'error',
              error: err instanceof Error ? err.message : 'Failed to start dual YouTube stream.',
            })
          );
        }
      } else if (msg.type === 'stop' && currentSession) {
        cleanupSession(currentSession, 'Zoom dual broadcast stopped.');
        currentSession = null;
      }
    });

    ws.on('close', () => {
      if (currentSession) {
        cleanupSession(currentSession, 'Screen capture WebSocket closed.');
        currentSession = null;
      }
    });
  });

  return wss;
}

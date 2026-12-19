import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  CameraOff,
  Hand,
  LogOut,
  MessageSquare,
  Mic,
  MicOff,
  Radio,
  Send,
  Users,
  Video,
  X,
} from 'lucide-react';
import type { RoomChatMessage, RoomPeer, RoomSnapshot } from '../types';
import { RTC_CONFIG, buildWsUrl } from '../utils/rtcConfig';

const PARTICIPANT_NAME_STORAGE_KEY = 'vanistream_participant_name_v1';

function RemoteVideoBox({
  peer,
  stream,
  large = false,
}: {
  peer: RoomPeer;
  stream: MediaStream | undefined;
  large?: boolean;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    if (videoRef.current && stream) {
      if (videoRef.current.srcObject !== stream) {
        videoRef.current.srcObject = stream;
      }
      void videoRef.current.play().catch(() => {});
    }
    if (audioRef.current && stream) {
      if (audioRef.current.srcObject !== stream) {
        audioRef.current.srcObject = stream;
      }
      void audioRef.current.play().catch(() => {});
    }
  }, [stream]);

  return (
    <div
      className={`relative bg-slate-900 overflow-hidden flex items-center justify-center ${
        large ? 'w-full h-full rounded-xl' : 'w-36 sm:w-44 aspect-video rounded-lg shrink-0 border border-slate-700'
      }`}
    >
      <video
        ref={videoRef}
        muted
        autoPlay
        playsInline
        className={`w-full h-full ${large ? 'object-contain' : 'object-cover'} ${
          peer.camOn && stream ? 'block' : 'hidden'
        }`}
      />
      <audio ref={audioRef} autoPlay playsInline />

      {(!peer.camOn || !stream) && (
        <div className="flex flex-col items-center justify-center gap-1.5 text-slate-300">
          <div
            className={`${
              large ? 'w-20 h-20 text-2xl' : 'w-10 h-10 text-sm'
            } rounded-full bg-slate-800 border border-slate-700 font-bold flex items-center justify-center`}
          >
            {peer.name.slice(0, 2).toUpperCase()}
          </div>
          {large && <span className="text-sm font-medium text-slate-300">{peer.name}</span>}
        </div>
      )}

      <div className="absolute bottom-2 left-2 flex items-center gap-1.5 px-2 py-0.5 rounded bg-slate-950/75 text-white text-[11px] font-medium max-w-[85%]">
        {peer.micOn ? (
          <Mic className="w-3 h-3 text-emerald-400 shrink-0" aria-hidden="true" />
        ) : (
          <MicOff className="w-3 h-3 text-red-400 shrink-0" aria-hidden="true" />
        )}
        <span className="truncate">{peer.name}</span>
        {peer.role === 'host' && (
          <span className="text-[10px] text-amber-300 font-semibold shrink-0">Host</span>
        )}
      </div>

      {peer.handRaised && (
        <span
          className="absolute top-2 right-2 px-1.5 py-0.5 rounded bg-amber-400 text-slate-950 text-[10px] font-semibold inline-flex items-center gap-1"
          title="Hand raised"
        >
          <Hand className="w-3 h-3" aria-hidden="true" />
        </span>
      )}
    </div>
  );
}

interface ParticipantRoomViewProps {
  roomId: string;
}

export function ParticipantRoomView({ roomId }: ParticipantRoomViewProps) {
  const lobbyVideoRef = useRef<HTMLVideoElement | null>(null);
  const selfVideoRef = useRef<HTMLVideoElement | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const peerConnectionsRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const remoteStreamsRef = useRef<Map<string, MediaStream>>(new Map());
  const selfPeerIdRef = useRef('');
  const intentionallyLeftRef = useRef(false);

  const [participantName, setParticipantName] = useState<string>(() => {
    try {
      return localStorage.getItem(PARTICIPANT_NAME_STORAGE_KEY) || '';
    } catch {
      return '';
    }
  });

  const [joined, setJoined] = useState(false);
  const [micOn, setMicOn] = useState(true);
  const [camOn, setCamOn] = useState(true);
  const [handRaised, setHandRaised] = useState(false);
  const [previewReady, setPreviewReady] = useState(false);
  const [mediaNotice, setMediaNotice] = useState('');
  const [toast, setToast] = useState('');
  const [removedReason, setRemovedReason] = useState('');

  const [roomInfo, setRoomInfo] = useState<RoomSnapshot | null>(null);
  const [peers, setPeers] = useState<RoomPeer[]>([]);
  const [hostLiveOnYouTube, setHostLiveOnYouTube] = useState(false);
  const [remoteStreamsVersion, setRemoteStreamsVersion] = useState(0);
  const [messages, setMessages] = useState<RoomChatMessage[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [drawer, setDrawer] = useState<'none' | 'chat' | 'people'>('none');

  const showToast = (text: string) => {
    setToast(text);
    window.setTimeout(() => {
      setToast((prev) => (prev === text ? '' : prev));
    }, 3500);
  };

  // Poll basic lobby info before joining
  useEffect(() => {
    if (joined) return;
    let active = true;
    const fetchInfo = async () => {
      try {
        const res = await fetch(`/api/direct-room/${encodeURIComponent(roomId)}`);
        if (!res.ok) return;
        const data = (await res.json()) as RoomSnapshot;
        if (active) setRoomInfo(data);
      } catch {
        // ignore
      }
    };
    void fetchInfo();
    const id = window.setInterval(() => void fetchInfo(), 4000);
    return () => {
      active = false;
      clearInterval(id);
    };
  }, [roomId, joined]);

  // Setup local preview in lobby
  const startLocalMedia = async (wantCam: boolean, wantMic: boolean) => {
    setMediaNotice('');
    if (!navigator.mediaDevices?.getUserMedia) {
      setMediaNotice('Camera/Mic not available in this browser — you can still join to watch & listen.');
      return null;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: wantCam ? { width: { ideal: 640 }, height: { ideal: 360 }, frameRate: { ideal: 24 } } : false,
        audio: wantMic
          ? { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
          : false,
      });
      localStreamRef.current = stream;
      setPreviewReady(true);
      if (lobbyVideoRef.current) {
        lobbyVideoRef.current.srcObject = stream;
        void lobbyVideoRef.current.play().catch(() => {});
      }
      if (selfVideoRef.current) {
        selfVideoRef.current.srcObject = stream;
        void selfVideoRef.current.play().catch(() => {});
      }
      return stream;
    } catch {
      setCamOn(false);
      setMicOn(false);
      setMediaNotice('Camera/Mic permission skipped or unavailable — joining in watch & listen mode.');
      return null;
    }
  };

  useEffect(() => {
    void startLocalMedia(true, true);
    return () => {
      intentionallyLeftRef.current = true;
      if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
      localStreamRef.current?.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
      for (const pc of peerConnectionsRef.current.values()) pc.close();
      peerConnectionsRef.current.clear();
      wsRef.current?.close();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (joined && selfVideoRef.current && localStreamRef.current) {
      selfVideoRef.current.srcObject = localStreamRef.current;
      void selfVideoRef.current.play().catch(() => {});
    }
  }, [joined]);

  const sendWs = (payload: Record<string, unknown>) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(payload));
    }
  };

  const closePeer = (peerId: string) => {
    const pc = peerConnectionsRef.current.get(peerId);
    if (pc) {
      pc.close();
      peerConnectionsRef.current.delete(peerId);
    }
    remoteStreamsRef.current.delete(peerId);
    setRemoteStreamsVersion((v) => v + 1);
  };

  const createPeerConnection = (targetPeerId: string): RTCPeerConnection => {
    const existing = peerConnectionsRef.current.get(targetPeerId);
    if (existing) existing.close();

    const pc = new RTCPeerConnection(RTC_CONFIG);
    peerConnectionsRef.current.set(targetPeerId, pc);

    if (localStreamRef.current) {
      for (const track of localStreamRef.current.getTracks()) {
        pc.addTrack(track, localStreamRef.current);
      }
    }

    pc.onicecandidate = (ev) => {
      if (ev.candidate) {
        sendWs({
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
      setRemoteStreamsVersion((v) => v + 1);
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
        if (peerConnectionsRef.current.get(targetPeerId) === pc) {
          closePeer(targetPeerId);
        }
      }
    };

    return pc;
  };

  const connectAndJoin = (displayName: string) => {
    intentionallyLeftRef.current = false;

    const connect = () => {
      if (intentionallyLeftRef.current) return;
      const ws = new WebSocket(buildWsUrl('/ws/direct-room'));
      wsRef.current = ws;

      ws.onopen = () => {
        ws.send(
          JSON.stringify({
            type: 'join',
            roomId,
            role: 'participant',
            peerId: selfPeerIdRef.current || undefined,
            name: displayName,
            micOn,
            camOn,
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
          setPeers(snapshot.peers);
          setMessages(snapshot.messages);
          setHostLiveOnYouTube(snapshot.hostLiveOnYouTube);
          // Host sends offers to newly joined participants; participants also offer to other participants
          for (const p of snapshot.peers) {
            if (p.id !== selfPeerIdRef.current && p.role === 'participant') {
              const pc = createPeerConnection(p.id);
              const offer = await pc.createOffer({
                offerToReceiveAudio: true,
                offerToReceiveVideo: true,
              });
              await pc.setLocalDescription(offer);
              sendWs({
                type: 'signal',
                targetPeerId: p.id,
                signal: { type: 'offer', sdp: offer },
              });
            }
          }
        } else if (
          type === 'peer:joined' ||
          type === 'peer:updated' ||
          type === 'room:state'
        ) {
          const snapshot = msg.snapshot as RoomSnapshot;
          setPeers(snapshot.peers);
          setMessages(snapshot.messages);
          setHostLiveOnYouTube(snapshot.hostLiveOnYouTube);
        } else if (type === 'peer:left') {
          closePeer(String(msg.peerId || ''));
          const snapshot = msg.snapshot as RoomSnapshot;
          setPeers(snapshot.peers);
          setHostLiveOnYouTube(snapshot.hostLiveOnYouTube);
        } else if (type === 'chat:message') {
          const chatMsg = msg.message as RoomChatMessage;
          setMessages((prev) =>
            prev.some((m) => m.id === chatMsg.id) ? prev : [...prev.slice(-49), chatMsg]
          );
        } else if (type === 'host:force-mute') {
          const aTrack = localStreamRef.current?.getAudioTracks()[0];
          if (aTrack) aTrack.enabled = false;
          setMicOn(false);
          showToast('Host muted your microphone.');
        } else if (type === 'host:removed') {
          intentionallyLeftRef.current = true;
          setRemovedReason(String(msg.reason || 'You were removed by the host.'));
          ws.close();
        } else if (type === 'error') {
          showToast(String(msg.error || 'Could not join room.'));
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
            sendWs({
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
        if (!intentionallyLeftRef.current) {
          reconnectTimerRef.current = window.setTimeout(connect, 2500);
        }
      };
    };

    connect();
  };

  const handleJoinSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = participantName.trim() || 'Student';
    setParticipantName(trimmed);
    try {
      localStorage.setItem(PARTICIPANT_NAME_STORAGE_KEY, trimmed);
    } catch {
      // ignore
    }
    setJoined(true);
    connectAndJoin(trimmed);
  };

  const toggleMic = () => {
    setMicOn((prev) => {
      const next = !prev;
      const track = localStreamRef.current?.getAudioTracks()[0];
      if (track) track.enabled = next;
      sendWs({ type: 'peer:update', micOn: next });
      return next;
    });
  };

  const toggleCam = () => {
    setCamOn((prev) => {
      const next = !prev;
      const track = localStreamRef.current?.getVideoTracks()[0];
      if (track) track.enabled = next;
      sendWs({ type: 'peer:update', camOn: next });
      return next;
    });
  };

  const toggleHand = () => {
    setHandRaised((prev) => {
      const next = !prev;
      sendWs({ type: 'peer:update', handRaised: next });
      return next;
    });
  };

  const handleLeave = () => {
    intentionallyLeftRef.current = true;
    sendWs({ type: 'leave' });
    wsRef.current?.close();
    for (const pc of peerConnectionsRef.current.values()) pc.close();
    peerConnectionsRef.current.clear();
    remoteStreamsRef.current.clear();
    setJoined(false);
    setPeers([]);
    setDrawer('none');
  };

  const handleSendChat = (e: React.FormEvent) => {
    e.preventDefault();
    const text = chatInput.trim();
    if (!text) return;
    sendWs({ type: 'chat:send', text });
    setChatInput('');
  };

  void remoteStreamsVersion;

  if (removedReason) {
    return (
      <div className="min-h-screen bg-slate-950 text-white flex items-center justify-center p-6">
        <div className="max-w-sm w-full bg-slate-900 border border-slate-800 rounded-2xl p-6 text-center space-y-4">
          <AlertCircle className="w-10 h-10 text-amber-400 mx-auto" />
          <h1 className="font-display text-lg font-bold">Removed from Room</h1>
          <p className="text-sm text-slate-300">{removedReason}</p>
          <button
            type="button"
            onClick={() => {
              window.location.href = '/';
            }}
            className="w-full py-2.5 px-4 bg-white text-slate-900 font-semibold text-sm rounded-lg hover:bg-slate-200 cursor-pointer"
          >
            Back to Home
          </button>
        </div>
      </div>
    );
  }

  if (!joined) {
    return (
      <div className="min-h-screen bg-slate-950 text-white flex flex-col">
        <header className="px-6 py-4 flex items-center justify-between border-b border-slate-800/80">
          <span className="font-display text-lg font-bold tracking-tight">VaniStream</span>
          <span className="font-mono text-xs text-slate-400">Room: {roomId}</span>
        </header>

        <main className="flex-1 flex items-center justify-center p-4 sm:p-6">
          <div className="max-w-3xl w-full grid grid-cols-1 md:grid-cols-12 gap-6 items-center">
            <div className="md:col-span-7 space-y-3">
              <div className="relative aspect-video bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden flex items-center justify-center">
                <video
                  ref={lobbyVideoRef}
                  muted
                  autoPlay
                  playsInline
                  className={`w-full h-full object-cover ${previewReady && camOn ? 'block' : 'hidden'}`}
                />
                {(!previewReady || !camOn) && (
                  <div className="flex flex-col items-center gap-2 text-slate-400">
                    <Video className="w-10 h-10" aria-hidden="true" />
                    <span className="text-xs">Camera is off</span>
                  </div>
                )}

                <div className="absolute bottom-3 inset-x-0 flex items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={toggleMic}
                    aria-label={micOn ? 'Mute microphone' : 'Unmute microphone'}
                    className={`w-10 h-10 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                      micOn
                        ? 'bg-slate-800/90 hover:bg-slate-700 text-white'
                        : 'bg-red-600 hover:bg-red-700 text-white'
                    }`}
                  >
                    {micOn ? <Mic className="w-4 h-4" /> : <MicOff className="w-4 h-4" />}
                  </button>
                  <button
                    type="button"
                    onClick={toggleCam}
                    aria-label={camOn ? 'Turn off camera' : 'Turn on camera'}
                    className={`w-10 h-10 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                      camOn
                        ? 'bg-slate-800/90 hover:bg-slate-700 text-white'
                        : 'bg-red-600 hover:bg-red-700 text-white'
                    }`}
                  >
                    {camOn ? <Camera className="w-4 h-4" /> : <CameraOff className="w-4 h-4" />}
                  </button>
                </div>
              </div>
              {mediaNotice && (
                <p className="text-xs text-amber-300">{mediaNotice}</p>
              )}
            </div>

            <form
              onSubmit={handleJoinSubmit}
              className="md:col-span-5 bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-4"
            >
              <div className="space-y-1">
                <h1 className="font-display text-xl font-bold">Join Live Class</h1>
                <p className="text-xs text-slate-400">
                  {roomInfo?.hostPresent
                    ? roomInfo.hostLiveOnYouTube
                      ? 'Host is live in the studio right now'
                      : 'Host is in the room & ready'
                    : 'Waiting for studio host to open the stream'}
                </p>
              </div>

              <div>
                <label
                  htmlFor="participant-name-input"
                  className="block text-xs font-medium text-slate-300 mb-1.5"
                >
                  Your Name
                </label>
                <input
                  id="participant-name-input"
                  type="text"
                  required
                  value={participantName}
                  onChange={(e) => setParticipantName(e.target.value)}
                  placeholder="Enter your name"
                  className="w-full px-3.5 py-2.5 text-sm bg-slate-950 border border-slate-700 rounded-lg text-white placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <button
                type="submit"
                className="w-full py-2.5 px-4 bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold rounded-lg transition-colors cursor-pointer"
              >
                Join Class
              </button>
            </form>
          </div>
        </main>
      </div>
    );
  }

  const hostPeer = peers.find((p) => p.role === 'host');
  const otherParticipants = peers.filter(
    (p) => p.role === 'participant' && p.id !== selfPeerIdRef.current
  );

  return (
    <div className="h-screen bg-slate-950 text-white flex flex-col overflow-hidden">
      {/* Slim Room Header */}
      <header className="px-4 py-2.5 border-b border-slate-800/80 flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <span className="font-display text-sm sm:text-base font-bold tracking-tight">
            VaniStream
          </span>
          <span className="font-mono text-xs text-slate-400 truncate hidden sm:inline">
            {roomId}
          </span>
          {hostLiveOnYouTube && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-red-600 text-white text-[11px] font-semibold">
              <Radio className="w-3 h-3" aria-hidden="true" />
              <span>LIVE</span>
            </span>
          )}
        </div>
        <span className="text-xs text-slate-300">
          {peers.length} {peers.length === 1 ? 'person' : 'people'} in room
        </span>
      </header>

      {toast && (
        <div className="fixed top-16 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-lg bg-slate-800 border border-slate-600 text-xs font-medium text-white shadow-lg">
          {toast}
        </div>
      )}

      {/* Stage + Optional Drawer */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        <div className="flex-1 flex flex-col p-3 sm:p-4 gap-3 min-w-0 min-h-0">
          {/* Main Host OBS Virtual Camera Stage */}
          <div className="flex-1 min-h-0 flex items-center justify-center">
            {hostPeer ? (
              <RemoteVideoBox
                peer={hostPeer}
                stream={remoteStreamsRef.current.get(hostPeer.id)}
                large
              />
            ) : (
              <div className="w-full h-full rounded-xl bg-slate-900 border border-slate-800 flex flex-col items-center justify-center gap-2 text-slate-400 p-6 text-center">
                <Video className="w-10 h-10 text-slate-600" aria-hidden="true" />
                <div className="text-sm font-semibold text-slate-200">
                  Waiting for Studio Host...
                </div>
                <p className="text-xs text-slate-400 max-w-xs">
                  As soon as the host opens Direct Live Studio, their video and audio will appear here automatically.
                </p>
              </div>
            )}
          </div>

          {/* Thumbnail Strip: Self + Other Participants */}
          <div className="flex items-center gap-2.5 overflow-x-auto pb-1 shrink-0">
            <div className="relative w-36 sm:w-44 aspect-video rounded-lg bg-slate-900 border border-blue-500/70 overflow-hidden shrink-0 flex items-center justify-center">
              <video
                ref={selfVideoRef}
                muted
                autoPlay
                playsInline
                className={`w-full h-full object-cover ${previewReady && camOn ? 'block' : 'hidden'}`}
              />
              {(!previewReady || !camOn) && (
                <div className="w-10 h-10 rounded-full bg-slate-800 font-bold text-sm flex items-center justify-center">
                  {participantName.slice(0, 2).toUpperCase()}
                </div>
              )}
              <div className="absolute bottom-1.5 left-1.5 flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-950/75 text-[10px] font-medium">
                {micOn ? (
                  <Mic className="w-2.5 h-2.5 text-emerald-400" />
                ) : (
                  <MicOff className="w-2.5 h-2.5 text-red-400" />
                )}
                <span>You</span>
              </div>
              {handRaised && (
                <span className="absolute top-1.5 right-1.5 p-1 rounded bg-amber-400 text-slate-950">
                  <Hand className="w-2.5 h-2.5" />
                </span>
              )}
            </div>

            {otherParticipants.map((p) => (
              <RemoteVideoBox
                key={p.id}
                peer={p}
                stream={remoteStreamsRef.current.get(p.id)}
              />
            ))}
          </div>
        </div>

        {/* Right Side Drawer (Chat / People) */}
        {drawer !== 'none' && (
          <aside className="w-80 bg-slate-900 border-l border-slate-800 flex flex-col shrink-0">
            <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between">
              <span className="text-sm font-semibold">
                {drawer === 'chat' ? 'Room Chat' : `Participants (${peers.length})`}
              </span>
              <button
                type="button"
                onClick={() => setDrawer('none')}
                className="text-slate-400 hover:text-white cursor-pointer"
                aria-label="Close panel"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {drawer === 'people' ? (
              <div className="flex-1 overflow-y-auto p-3 space-y-2">
                {peers.map((p) => (
                  <div
                    key={p.id}
                    className="flex items-center justify-between px-3 py-2 rounded-lg bg-slate-800/70 text-xs"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-medium truncate">
                        {p.name}
                        {p.id === selfPeerIdRef.current ? ' (You)' : ''}
                      </span>
                      {p.role === 'host' && (
                        <span className="text-[10px] font-semibold text-amber-300">Host</span>
                      )}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {p.handRaised && <Hand className="w-3.5 h-3.5 text-amber-400" />}
                      {p.micOn ? (
                        <Mic className="w-3.5 h-3.5 text-emerald-400" />
                      ) : (
                        <MicOff className="w-3.5 h-3.5 text-slate-400" />
                      )}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <>
                <div className="flex-1 overflow-y-auto p-3 space-y-2.5 text-xs">
                  {messages.length === 0 ? (
                    <div className="text-slate-500 text-center py-6">No messages yet.</div>
                  ) : (
                    messages.map((m) => (
                      <div key={m.id}>
                        <span
                          className={`font-semibold mr-1.5 ${
                            m.role === 'host' ? 'text-amber-300' : 'text-blue-300'
                          }`}
                        >
                          {m.name}
                          {m.role === 'host' ? ' (Host)' : ''}:
                        </span>
                        <span className="text-slate-200 break-words">{m.text}</span>
                      </div>
                    ))
                  )}
                </div>
                <form
                  onSubmit={handleSendChat}
                  className="p-3 border-t border-slate-800 flex gap-2"
                >
                  <input
                    type="text"
                    value={chatInput}
                    onChange={(e) => setChatInput(e.target.value)}
                    placeholder="Ask a doubt..."
                    className="flex-1 px-3 py-2 text-xs bg-slate-950 border border-slate-700 rounded-lg text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                  <button
                    type="submit"
                    className="px-3 py-2 bg-blue-600 hover:bg-blue-700 rounded-lg cursor-pointer"
                    aria-label="Send message"
                  >
                    <Send className="w-3.5 h-3.5" />
                  </button>
                </form>
              </>
            )}
          </aside>
        )}
      </div>

      {/* Bottom Zoom-Style Controls */}
      <footer className="px-4 py-3 border-t border-slate-800 bg-slate-900/95 flex items-center justify-center gap-2 sm:gap-3 shrink-0">
        <button
          type="button"
          onClick={toggleMic}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium cursor-pointer transition-colors ${
            micOn
              ? 'bg-slate-800 hover:bg-slate-700 text-white'
              : 'bg-red-600 hover:bg-red-700 text-white'
          }`}
        >
          {micOn ? <Mic className="w-4 h-4" /> : <MicOff className="w-4 h-4" />}
          <span className="hidden sm:inline">{micOn ? 'Mute' : 'Unmute'}</span>
        </button>

        <button
          type="button"
          onClick={toggleCam}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium cursor-pointer transition-colors ${
            camOn
              ? 'bg-slate-800 hover:bg-slate-700 text-white'
              : 'bg-red-600 hover:bg-red-700 text-white'
          }`}
        >
          {camOn ? <Camera className="w-4 h-4" /> : <CameraOff className="w-4 h-4" />}
          <span className="hidden sm:inline">{camOn ? 'Stop Video' : 'Start Video'}</span>
        </button>

        <button
          type="button"
          onClick={toggleHand}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium cursor-pointer transition-colors ${
            handRaised
              ? 'bg-amber-400 text-slate-950'
              : 'bg-slate-800 hover:bg-slate-700 text-white'
          }`}
        >
          <Hand className="w-4 h-4" />
          <span className="hidden sm:inline">{handRaised ? 'Lower Hand' : 'Raise Hand'}</span>
        </button>

        <button
          type="button"
          onClick={() => setDrawer((d) => (d === 'people' ? 'none' : 'people'))}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium cursor-pointer transition-colors ${
            drawer === 'people'
              ? 'bg-blue-600 text-white'
              : 'bg-slate-800 hover:bg-slate-700 text-white'
          }`}
        >
          <Users className="w-4 h-4" />
          <span className="hidden sm:inline">People</span>
        </button>

        <button
          type="button"
          onClick={() => setDrawer((d) => (d === 'chat' ? 'none' : 'chat'))}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium cursor-pointer transition-colors ${
            drawer === 'chat'
              ? 'bg-blue-600 text-white'
              : 'bg-slate-800 hover:bg-slate-700 text-white'
          }`}
        >
          <MessageSquare className="w-4 h-4" />
          <span className="hidden sm:inline">Chat</span>
        </button>

        <button
          type="button"
          onClick={handleLeave}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold cursor-pointer transition-colors ml-2"
        >
          <LogOut className="w-4 h-4" />
          <span>Leave</span>
        </button>
      </footer>
    </div>
  );
}

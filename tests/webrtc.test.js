import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_ICE_SERVERS,
  PartnerCallManager,
  decryptE2eeControlPayload,
  deriveSharedAesGcmKey,
  extractCandidateType,
  generateCallEcdhKeyPair,
  generateStaticAuthOpenRelayServers,
  resolveIceServers,
  saveTurnConfig,
  clearTurnConfig
} from '../public/js/webrtc.js';

function createFakeMediaEnv() {
  class FakeTrack {
    constructor(kind, id) {
      this.kind = kind;
      this.id = id;
      this.readyState = 'live';
      this.enabled = true;
      this.muted = false;
    }
    stop() {
      this.readyState = 'ended';
    }
  }

  class FakeMediaStream {
    constructor(tracks = []) {
      this._tracks = [...tracks];
    }
    getTracks() {
      return [...this._tracks];
    }
    getAudioTracks() {
      return this._tracks.filter((t) => t.kind === 'audio');
    }
    getVideoTracks() {
      return this._tracks.filter((t) => t.kind === 'video');
    }
    addTrack(track) {
      this._tracks.push(track);
    }
    removeTrack(track) {
      this._tracks = this._tracks.filter((t) => t !== track);
    }
  }

  const createdPcs = [];
  class FakeRTCPeerConnection {
    constructor(config) {
      this.config = config;
      this.signalingState = 'stable';
      this.iceConnectionState = 'new';
      this.connectionState = 'new';
      this.localDescription = null;
      this.remoteDescription = null;
      this.senders = [];
      this.ops = [];
      this.closed = false;
      createdPcs.push(this);
    }
    addTrack(track) {
      this.ops.push(`addTrack:${track.kind}`);
      const sender = {
        track,
        async replaceTrack(nextTrack) {
          sender.track = nextTrack;
        }
      };
      this.senders.push(sender);
    }
    getSenders() {
      return this.senders;
    }
    async createOffer(opts = {}) {
      this.ops.push(`createOffer:${Boolean(opts.iceRestart)}`);
      return { type: 'offer', sdp: opts.iceRestart ? 'v=0-restart' : 'v=0-offer' };
    }
    async createAnswer() {
      this.ops.push('createAnswer');
      return { type: 'answer', sdp: 'v=0-answer' };
    }
    async setLocalDescription(desc) {
      this.ops.push(`setLocalDescription:${desc.type}`);
      if (desc.type === 'rollback') {
        this.signalingState = 'stable';
        return;
      }
      this.localDescription = desc;
      this.signalingState = desc.type === 'offer' ? 'have-local-offer' : 'stable';
    }
    async setRemoteDescription(desc) {
      this.ops.push(`setRemoteDescription:${desc.type}`);
      this.remoteDescription = desc;
      this.signalingState = desc.type === 'offer' ? 'have-remote-offer' : 'stable';
    }
    async addIceCandidate(cand) {
      this.ops.push(`addIceCandidate:${cand.candidate}`);
    }
    close() {
      this.closed = true;
    }
  }

  const prev = {
    RTCPeerConnection: globalThis.RTCPeerConnection,
    RTCSessionDescription: globalThis.RTCSessionDescription,
    RTCIceCandidate: globalThis.RTCIceCandidate,
    MediaStream: globalThis.MediaStream,
    navigator: globalThis.navigator
  };

  globalThis.RTCPeerConnection = FakeRTCPeerConnection;
  globalThis.RTCSessionDescription = class {
    constructor(init) {
      Object.assign(this, init);
    }
  };
  globalThis.RTCIceCandidate = class {
    constructor(init) {
      Object.assign(this, init);
    }
  };
  globalThis.MediaStream = FakeMediaStream;
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      mediaDevices: {
        async getUserMedia({ video }) {
          const tracks = [new FakeTrack('audio', 'a-local')];
          if (video) tracks.push(new FakeTrack('video', 'v-local'));
          return new FakeMediaStream(tracks);
        }
      }
    }
  });

  return {
    FakeTrack,
    FakeMediaStream,
    createdPcs,
    restore() {
      globalThis.RTCPeerConnection = prev.RTCPeerConnection;
      globalThis.RTCSessionDescription = prev.RTCSessionDescription;
      globalThis.RTCIceCandidate = prev.RTCIceCandidate;
      globalThis.MediaStream = prev.MediaStream;
      if (prev.navigator === undefined) {
        delete globalThis.navigator;
      } else {
        Object.defineProperty(globalThis, 'navigator', {
          configurable: true,
          value: prev.navigator
        });
      }
    }
  };
}

test('WebRTC: extractCandidateType parses host, srflx, relay candidates', () => {
  assert.equal(extractCandidateType('candidate:1 1 udp 2122260223 192.168.1.2 50000 typ host'), 'host');
  assert.equal(extractCandidateType('candidate:2 1 udp 1686052607 203.0.113.5 54321 typ srflx raddr 192.168.1.2'), 'srflx');
  assert.equal(extractCandidateType('candidate:3 1 tcp 33562623 198.51.100.2 443 typ relay raddr 0.0.0.0'), 'relay');
  assert.equal(extractCandidateType(''), null);
});

test('WebRTC: resolveIceServers includes turns:443 TLS and prepends dynamic turnApiUrl servers', async () => {
  const hasTurns443 = DEFAULT_ICE_SERVERS.some((s) => String(s.urls).startsWith('turns:') && String(s.urls).includes(':443'));
  assert.equal(hasTurns443, true);

  const resolved = await resolveIceServers({
    forceRefresh: true,
    configOverride: {
      turnApiUrl: 'https://example.metered.live/api/v1/turn/credentials?apiKey=testkey',
      iceServers: [{ urls: 'turn:custom.example.com:3478', username: 'u', credential: 'p' }]
    },
    fetchImpl: async () => ({
      ok: true,
      async json() {
        return [{ urls: 'turns:dyn.example.com:443?transport=tcp', username: 'dyn', credential: 'sec' }];
      }
    })
  });

  assert.equal(resolved[0].urls, 'turns:dyn.example.com:443?transport=tcp');
  assert.equal(resolved[1].urls, 'turn:custom.example.com:3478');
  assert.equal(resolved.length > 5, true);

  const staticAuth = await generateStaticAuthOpenRelayServers();
  assert.equal(staticAuth.length, 5);
  assert.equal(staticAuth[4].urls, 'turns:staticauth.openrelay.metered.ca:443?transport=tcp');
  assert.match(staticAuth[0].username, /^\d+:couplegoal$/);
  assert.ok(staticAuth[0].credential.length > 10);
});

test('WebRTC: offer is always sent before buffered ICE, callee binds tracks after setRemoteDescription, and ontrack emits fresh MediaStream snapshots', async () => {
  const env = createFakeMediaEnv();
  try {
    const sentA = [];
    const sentB = [];
    const remoteSnapshotsB = [];

    const caller = new PartnerCallManager({
      sendSignal: async (type, payload) => sentA.push({ type, payload }),
      onStatusChange: () => {},
      onRemoteStream: () => {},
      onLocalStream: () => {},
      onIncomingCall: () => {},
      onCallEnded: () => {},
      getIsPolitePeer: () => false
    });

    const callee = new PartnerCallManager({
      sendSignal: async (type, payload) => sentB.push({ type, payload }),
      onStatusChange: () => {},
      onRemoteStream: (stream) => remoteSnapshotsB.push(stream),
      onLocalStream: () => {},
      onIncomingCall: () => {},
      onCallEnded: () => {},
      getIsPolitePeer: () => true
    });

    await caller.startCall({ video: true });
    assert.equal(sentA[0].type, 'call_invite');
    const callId = sentA[0].payload.callId;

    await callee.handleSignal('call_invite', sentA[0].payload);
    await callee.acceptCall({ video: true });
    assert.equal(sentB[0].type, 'call_accept');
    assert.equal(sentB[0].payload.callId, callId);

    await caller.handleSignal('call_accept', sentB[0].payload);
    const callerPc = env.createdPcs[0];
    assert.equal(callerPc.config.iceCandidatePoolSize, 2);

    // Emit an ICE candidate before descriptionSent would ever precede offer, plus empty end-of-candidates
    callerPc.onicecandidate({ candidate: null });
    callerPc.onicecandidate({ candidate: { candidate: '', sdpMid: '0', sdpMLineIndex: 0 } });
    callerPc.onicecandidate({
      candidate: {
        candidate: 'candidate:3 1 tcp 33562623 198.51.100.2 443 typ relay',
        sdpMid: '0',
        sdpMLineIndex: 0
      }
    });
    await caller.sendQueue;

    const typesA = sentA.map((m) => m.type);
    assert.deepEqual(typesA, ['call_invite', 'offer', 'ice']);

    // Stale ICE from a different callId must be ignored
    await callee.handleSignal('ice', {
      candidate: 'candidate:9 1 udp 1 1.2.3.4 9999 typ host',
      sdpMid: '0',
      sdpMLineIndex: 0,
      callId: 'old-stale-call'
    });
    assert.equal(callee.pendingIce.length, 0);

    // Deliver offer and ICE to callee
    await callee.handleSignal('offer', sentA[1].payload);
    await callee.handleSignal('ice', sentA[2].payload);

    const calleePc = env.createdPcs[1];
    const setRemoteIdx = calleePc.ops.indexOf('setRemoteDescription:offer');
    const addTrackAudioIdx = calleePc.ops.indexOf('addTrack:audio');
    const addTrackVideoIdx = calleePc.ops.indexOf('addTrack:video');
    assert.ok(setRemoteIdx >= 0);
    assert.ok(addTrackAudioIdx > setRemoteIdx);
    assert.ok(addTrackVideoIdx > setRemoteIdx);

    // Simulate audio arriving first, then video arriving second on callee
    const remoteAudio = new env.FakeTrack('audio', 'r-audio');
    const remoteVideo = new env.FakeTrack('video', 'r-video');
    calleePc.ontrack({ track: remoteAudio, streams: [] });
    calleePc.ontrack({ track: remoteVideo, streams: [] });

    assert.equal(remoteSnapshotsB.length, 2);
    assert.notEqual(remoteSnapshotsB[0], remoteSnapshotsB[1]);
    assert.equal(remoteSnapshotsB[1].getTracks().length, 2);
    caller.hangup(false);
    callee.hangup(false);
  } finally {
    env.restore();
  }
});

test('WebRTC E2EE: ECDH P-256 key exchange derives matching 12-digit safety code & AES-GCM encrypts DataChannel media state', async () => {
  const env = createFakeMediaEnv();
  try {
    const sentA = [];
    const sentB = [];
    const peerStatesB = [];

    // Enhance FakeRTCPeerConnection instances with paired DataChannels for this test
    const OrigPc = globalThis.RTCPeerConnection;
    const channels = [];
    globalThis.RTCPeerConnection = class extends OrigPc {
      createDataChannel(label) {
        const dcA = {
          label,
          readyState: 'open',
          send(data) {
            if (dcB.onmessage) dcB.onmessage({ data });
          },
          close() { this.readyState = 'closed'; }
        };
        const dcB = {
          label,
          readyState: 'open',
          send(data) {
            if (dcA.onmessage) dcA.onmessage({ data });
          },
          close() { this.readyState = 'closed'; }
        };
        channels.push({ dcA, dcB });
        return dcA;
      }
    };

    const caller = new PartnerCallManager({
      sendSignal: async (type, payload) => sentA.push({ type, payload }),
      onStatusChange: () => {},
      onRemoteStream: () => {},
      onLocalStream: () => {},
      onIncomingCall: () => {},
      onCallEnded: () => {},
      getIsPolitePeer: () => false
    });

    const callee = new PartnerCallManager({
      sendSignal: async (type, payload) => sentB.push({ type, payload }),
      onStatusChange: () => {},
      onRemoteStream: () => {},
      onLocalStream: () => {},
      onIncomingCall: () => {},
      onCallEnded: () => {},
      onPeerMediaState: (st) => peerStatesB.push(st),
      getIsPolitePeer: () => true
    });

    await caller.startCall({ video: false });
    assert.ok(sentA[0].payload.ecdhPub);

    await callee.handleSignal('call_invite', sentA[0].payload);
    await callee.acceptCall({ video: false });
    assert.ok(sentB[0].payload.ecdhPub);

    await caller.handleSignal('call_accept', sentB[0].payload);
    await callee.handleSignal('offer', sentA[1].payload);
    await caller.handleSignal('answer', sentB[1].payload);

    // Wire callee's paired data channel
    assert.equal(channels.length, 1);
    callee.pc.ondatachannel({ channel: channels[0].dcB });

    const infoA = caller.getEncryptionInfo();
    const infoB = callee.getEncryptionInfo();
    assert.equal(infoA.ecdhVerified, true);
    assert.equal(infoB.ecdhVerified, true);
    assert.match(infoA.safetyCode, /^\d{4} \d{4} \d{4}$/);
    assert.equal(infoA.safetyCode, infoB.safetyCode);

    // Toggle mic on caller and verify callee receives decrypted micMuted: true over DataChannel
    const muted = caller.toggleMic();
    assert.equal(muted, true);
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(peerStatesB.some((s) => s.micMuted === true), true);

    caller.hangup(false);
    callee.hangup(false);
  } finally {
    env.restore();
  }
});

test('WebRTC: voice call upgrades seamlessly to video, flips camera via replaceTrack, and recovers dropped mic track', async () => {
  const env = createFakeMediaEnv();
  try {
    const sentA = [];
    const mgr = new PartnerCallManager({
      sendSignal: async (type, payload) => sentA.push({ type, payload }),
      onStatusChange: () => {},
      onRemoteStream: () => {},
      onLocalStream: () => {},
      onIncomingCall: () => {},
      onCallEnded: () => {},
      getIsPolitePeer: () => false
    });

    // Start voice-only call
    await mgr.startCall({ video: false });
    assert.equal(mgr.localStream.getAudioTracks().length, 1);
    assert.equal(mgr.localStream.getVideoTracks().length, 0);

    await mgr.handleSignal('call_accept', { video: false, callId: mgr.callId });
    await mgr.handleSignal('answer', { type: 'answer', sdp: 'v=0-ans', callId: mgr.callId });

    // Upgrade voice -> video mid-call
    const camOff = await mgr.toggleOrEnableCam();
    assert.equal(camOff, false);
    assert.equal(mgr.isVideoCall, true);
    assert.equal(mgr.localStream.getVideoTracks().length, 1);
    // Renegotiation offer should have been sent
    assert.equal(sentA.filter((s) => s.type === 'offer').length, 2);

    // Flip camera front -> back without renegotiation
    const nextFacing = await mgr.switchCamera();
    assert.equal(nextFacing, 'environment');
    assert.equal(sentA.filter((s) => s.type === 'offer').length, 2);

    // Simulate OS dropping mic track unexpectedly -> should recover mic track automatically
    const origAudioTrack = mgr.localStream.getAudioTracks()[0];
    origAudioTrack.onended();
    await new Promise((r) => setTimeout(r, 20));
    const recoveredTracks = mgr.localStream.getAudioTracks();
    assert.equal(recoveredTracks.length, 1);
    assert.equal(recoveredTracks[0].readyState, 'live');
    assert.notEqual(recoveredTracks[0], origAudioTrack);

    mgr.hangup(false);
  } finally {
    env.restore();
  }
});

test('WebRTC: ICE failure triggers automatic iceRestart offer instead of immediately hanging up', async () => {
  const env = createFakeMediaEnv();
  try {
    const sent = [];
    const issues = [];
    let endedCount = 0;

    const mgr = new PartnerCallManager({
      sendSignal: async (type, payload) => sent.push({ type, payload }),
      onStatusChange: () => {},
      onRemoteStream: () => {},
      onLocalStream: () => {},
      onIncomingCall: () => {},
      onCallEnded: () => { endedCount += 1; },
      onConnectionIssue: (info) => issues.push(info),
      getIsPolitePeer: () => false
    });

    await mgr.startCall({ video: true });
    await mgr.handleSignal('call_accept', { video: true, callId: mgr.callId });
    await mgr.handleSignal('answer', { type: 'answer', sdp: 'v=0-ans', callId: mgr.callId });

    const pc = env.createdPcs[0];
    assert.equal(pc.signalingState, 'stable');

    // Simulate ICE failed -> should trigger iceRestart offer rather than hangup
    pc.iceConnectionState = 'failed';
    await pc.oniceconnectionstatechange();
    await mgr.sendQueue;

    const offers = sent.filter((s) => s.type === 'offer');
    assert.equal(offers.length, 2);
    assert.equal(offers[1].payload.sdp, 'v=0-restart');
    assert.equal(endedCount, 0);
    mgr.hangup(false);
  } finally {
    env.restore();
  }
});

test('WebRTC: retryConnection with forceRelay sends resetPc so callee rebuilds PeerConnection cleanly', async () => {
  const env = createFakeMediaEnv();
  try {
    const sentA = [];
    const sentB = [];

    const caller = new PartnerCallManager({
      sendSignal: async (type, payload) => sentA.push({ type, payload }),
      onStatusChange: () => {},
      onRemoteStream: () => {},
      onLocalStream: () => {},
      onIncomingCall: () => {},
      onCallEnded: () => {},
      getIsPolitePeer: () => false
    });

    const callee = new PartnerCallManager({
      sendSignal: async (type, payload) => sentB.push({ type, payload }),
      onStatusChange: () => {},
      onRemoteStream: () => {},
      onLocalStream: () => {},
      onIncomingCall: () => {},
      onCallEnded: () => {},
      getIsPolitePeer: () => true
    });

    await caller.startCall({ video: true });
    await callee.handleSignal('call_invite', sentA[0].payload);
    await callee.acceptCall({ video: true });
    await caller.handleSignal('call_accept', sentB[0].payload);
    await callee.handleSignal('offer', sentA[1].payload);
    await caller.handleSignal('answer', sentB[1].payload);

    const oldCalleePc = env.createdPcs[1];
    assert.equal(oldCalleePc.closed, false);

    await caller.retryConnection({ forceRelay: true });
    const relayOffer = sentA[sentA.length - 1];
    assert.equal(relayOffer.type, 'offer');
    assert.equal(relayOffer.payload.resetPc, true);

    await callee.handleSignal('offer', relayOffer.payload);
    assert.equal(oldCalleePc.closed, true);
    assert.equal(env.createdPcs.length, 4);

    caller.hangup(false);
    callee.hangup(false);
  } finally {
    env.restore();
  }
});

test('WebRTC Privacy & Security: decryptE2eeControlPayload blocks plaintext downgrade and forceRelayOnly strips non-relay ICE', async () => {
  const kpA = await generateCallEcdhKeyPair();
  const kpB = await generateCallEcdhKeyPair();
  const aesKey = await deriveSharedAesGcmKey(kpA.keyPair.privateKey, kpB.publicKeyB64);
  assert.ok(aesKey);

  // Plaintext downgrade attempt must fail closed when encryption key is present
  const downgraded = await decryptE2eeControlPayload(aesKey, JSON.stringify({ plain: { type: 'media_state', micMuted: true } }));
  assert.equal(downgraded, null);

  // forceRelayOnly mode must configure iceTransportPolicy='relay' and suppress host/srflx candidates
  const env = createFakeMediaEnv();
  const prevStorage = globalThis.localStorage;
  const memStore = new Map();
  globalThis.localStorage = {
    getItem: (k) => (memStore.has(k) ? memStore.get(k) : null),
    setItem: (k, v) => memStore.set(k, String(v)),
    removeItem: (k) => memStore.delete(k)
  };
  try {
    saveTurnConfig({ forceRelayOnly: true });
    const sent = [];
    const mgr = new PartnerCallManager({
      sendSignal: async (type, payload) => sent.push({ type, payload }),
      onStatusChange: () => {},
      onRemoteStream: () => {},
      onLocalStream: () => {},
      onIncomingCall: () => {},
      onCallEnded: () => {},
      getIsPolitePeer: () => false
    });
    await mgr.startCall({ video: false });
    await mgr.handleSignal('call_accept', { video: false, callId: mgr.callId });
    const pc = env.createdPcs[0];
    assert.equal(pc.config.iceTransportPolicy, 'relay');

    pc.onicecandidate({
      candidate: { candidate: 'candidate:1 1 udp 1 192.168.1.10 5000 typ host', sdpMid: '0', sdpMLineIndex: 0 }
    });
    pc.onicecandidate({
      candidate: { candidate: 'candidate:2 1 udp 1 203.0.113.9 5001 typ srflx', sdpMid: '0', sdpMLineIndex: 0 }
    });
    pc.onicecandidate({
      candidate: { candidate: 'candidate:3 1 tcp 1 198.51.100.2 443 typ relay', sdpMid: '0', sdpMLineIndex: 0 }
    });
    await mgr.sendQueue;

    const icePayloads = sent.filter((s) => s.type === 'ice').map((s) => s.payload.candidate);
    assert.equal(icePayloads.length, 1);
    assert.match(icePayloads[0], /\btyp relay\b/);
    mgr.hangup(false);
    clearTurnConfig();
  } finally {
    globalThis.localStorage = prevStorage;
    env.restore();
  }
});

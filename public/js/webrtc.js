import { firebaseConfig } from './firebase-config.js?v=20261205-1';

const TURN_STORAGE_KEY = 'couplegoal_turn_config';
const ICE_CACHE_TTL_MS = 5 * 60 * 1000;

function getRoot() {
  if (typeof globalThis !== 'undefined') return globalThis;
  if (typeof window !== 'undefined') return window;
  if (typeof self !== 'undefined') return self;
  return {};
}

function getSubtleCrypto() {
  const root = getRoot();
  return root.crypto && root.crypto.subtle ? root.crypto.subtle : null;
}

function bytesToBase64(bytes) {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const root = getRoot();
  if (typeof root.btoa === 'function') {
    let bin = '';
    for (let i = 0; i < arr.length; i += 1) {
      bin += String.fromCharCode(arr[i]);
    }
    return root.btoa(bin);
  }
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(arr).toString('base64');
  }
  return '';
}

function base64ToBytes(b64) {
  const root = getRoot();
  if (typeof root.atob === 'function') {
    const bin = root.atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) {
      out[i] = bin.charCodeAt(i);
    }
    return out;
  }
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(b64, 'base64'));
  }
  return new Uint8Array(0);
}

export function extractDtlsFingerprint(sdp) {
  if (typeof sdp !== 'string') return null;
  const match = sdp.match(/^a=fingerprint:([^\r\n]+)/im);
  return match ? match[1].trim().toLowerCase() : null;
}

export async function generateCallEcdhKeyPair() {
  const subtle = getSubtleCrypto();
  if (!subtle) return null;
  try {
    const keyPair = await subtle.generateKey(
      { name: 'ECDH', namedCurve: 'P-256' },
      false,
      ['deriveBits']
    );
    const rawPub = await subtle.exportKey('raw', keyPair.publicKey);
    return {
      keyPair,
      publicKeyB64: bytesToBase64(new Uint8Array(rawPub))
    };
  } catch (_err) {
    return null;
  }
}

export async function deriveSharedAesGcmKey(privateKey, remotePublicKeyB64) {
  const subtle = getSubtleCrypto();
  if (!subtle || !privateKey || !remotePublicKeyB64) return null;
  try {
    const remoteRaw = base64ToBytes(remotePublicKeyB64);
    const remotePubKey = await subtle.importKey(
      'raw',
      remoteRaw,
      { name: 'ECDH', namedCurve: 'P-256' },
      false,
      []
    );
    const sharedBits = await subtle.deriveBits(
      { name: 'ECDH', public: remotePubKey },
      privateKey,
      256
    );
    const hkdfKey = await subtle.importKey('raw', sharedBits, 'HKDF', false, ['deriveKey']);
    const enc = new TextEncoder();
    return await subtle.deriveKey(
      {
        name: 'HKDF',
        hash: 'SHA-256',
        salt: enc.encode('couplegoal-e2ee-v1'),
        info: enc.encode('webrtc-ctrl-aes-gcm')
      },
      hkdfKey,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt']
    );
  } catch (_err) {
    return null;
  }
}

export async function computeE2eeSafetyCode({
  callId = '',
  localPubB64 = '',
  remotePubB64 = '',
  localFingerprint = '',
  remoteFingerprint = ''
} = {}) {
  const subtle = getSubtleCrypto();
  if (!subtle || (!localPubB64 && !localFingerprint)) return null;
  try {
    const pubs = [String(localPubB64 || ''), String(remotePubB64 || '')].sort();
    const fps = [String(localFingerprint || ''), String(remoteFingerprint || '')].sort();
    const material = `couplegoal-e2ee|${callId || ''}|${pubs[0]}|${pubs[1]}|${fps[0]}|${fps[1]}`;
    const digest = await subtle.digest('SHA-256', new TextEncoder().encode(material));
    const bytes = new Uint8Array(digest);
    let digits = '';
    for (let i = 0; i < 6; i += 1) {
      const val = ((bytes[i * 2] << 8) | bytes[i * 2 + 1]) % 100;
      digits += String(val).padStart(2, '0');
    }
    return `${digits.slice(0, 4)} ${digits.slice(4, 8)} ${digits.slice(8, 12)}`;
  } catch (_err) {
    return null;
  }
}

export async function encryptE2eeControlPayload(aesKey, payloadObj) {
  const json = JSON.stringify(payloadObj);
  const subtle = getSubtleCrypto();
  const root = getRoot();
  if (!aesKey || !subtle || !root.crypto || typeof root.crypto.getRandomValues !== 'function') {
    return JSON.stringify({ plain: payloadObj });
  }
  const iv = new Uint8Array(12);
  root.crypto.getRandomValues(iv);
  const ct = await subtle.encrypt(
    { name: 'AES-GCM', iv },
    aesKey,
    new TextEncoder().encode(json)
  );
  return JSON.stringify({
    v: 1,
    iv: bytesToBase64(iv),
    ct: bytesToBase64(new Uint8Array(ct))
  });
}

export async function decryptE2eeControlPayload(aesKey, rawText, { requireEncryption = Boolean(aesKey) } = {}) {
  const parsed = JSON.parse(rawText);
  if (parsed && parsed.plain) {
    if (requireEncryption || aesKey) return null;
    return parsed.plain;
  }
  if (!aesKey || !parsed || !parsed.iv || !parsed.ct) return null;
  const subtle = getSubtleCrypto();
  if (!subtle) return null;
  const pt = await subtle.decrypt(
    { name: 'AES-GCM', iv: base64ToBytes(parsed.iv) },
    aesKey,
    base64ToBytes(parsed.ct)
  );
  return JSON.parse(new TextDecoder().decode(pt));
}

export const DEFAULT_STUN_SERVERS = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun2.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
  { urls: 'stun:stun.relay.metered.ca:80' },
  { urls: 'stun:openrelay.metered.ca:80' }
];

export const DEFAULT_PUBLIC_TURN_SERVERS = [
  {
    urls: 'turn:openrelay.metered.ca:80',
    username: 'openrelayproject',
    credential: 'openrelayproject'
  },
  {
    urls: 'turn:openrelay.metered.ca:80?transport=tcp',
    username: 'openrelayproject',
    credential: 'openrelayproject'
  },
  {
    urls: 'turn:openrelay.metered.ca:443',
    username: 'openrelayproject',
    credential: 'openrelayproject'
  },
  {
    urls: 'turn:openrelay.metered.ca:443?transport=tcp',
    username: 'openrelayproject',
    credential: 'openrelayproject'
  },
  {
    urls: 'turns:openrelay.metered.ca:443?transport=tcp',
    username: 'openrelayproject',
    credential: 'openrelayproject'
  }
];

export const DEFAULT_ICE_SERVERS = [...DEFAULT_STUN_SERVERS, ...DEFAULT_PUBLIC_TURN_SERVERS];

let cachedDynamicIce = { url: '', servers: null, fetchedAt: 0 };

export function loadSavedTurnConfig() {
  try {
    if (typeof localStorage === 'undefined') {
      return { turnApiUrl: '', customTurnUrl: '', customTurnUser: '', customTurnCredential: '', forceRelayOnly: false };
    }
    const raw = localStorage.getItem(TURN_STORAGE_KEY);
    if (!raw) {
      return { turnApiUrl: '', customTurnUrl: '', customTurnUser: '', customTurnCredential: '', forceRelayOnly: false };
    }
    const parsed = JSON.parse(raw);
    return {
      turnApiUrl: typeof parsed.turnApiUrl === 'string' ? parsed.turnApiUrl.trim() : '',
      customTurnUrl: typeof parsed.customTurnUrl === 'string' ? parsed.customTurnUrl.trim() : '',
      customTurnUser: typeof parsed.customTurnUser === 'string' ? parsed.customTurnUser.trim() : '',
      customTurnCredential: typeof parsed.customTurnCredential === 'string' ? parsed.customTurnCredential.trim() : '',
      forceRelayOnly: Boolean(parsed.forceRelayOnly)
    };
  } catch (_err) {
    return { turnApiUrl: '', customTurnUrl: '', customTurnUser: '', customTurnCredential: '', forceRelayOnly: false };
  }
}

export function saveTurnConfig(cfg = {}) {
  cachedDynamicIce = { url: '', servers: null, fetchedAt: 0 };
  const clean = {
    turnApiUrl: typeof cfg.turnApiUrl === 'string' ? cfg.turnApiUrl.trim() : '',
    customTurnUrl: typeof cfg.customTurnUrl === 'string' ? cfg.customTurnUrl.trim() : '',
    customTurnUser: typeof cfg.customTurnUser === 'string' ? cfg.customTurnUser.trim() : '',
    customTurnCredential: typeof cfg.customTurnCredential === 'string' ? cfg.customTurnCredential.trim() : '',
    forceRelayOnly: Boolean(cfg.forceRelayOnly)
  };
  if (typeof localStorage !== 'undefined') {
    localStorage.setItem(TURN_STORAGE_KEY, JSON.stringify(clean));
  }
  return clean;
}

export function clearTurnConfig() {
  cachedDynamicIce = { url: '', servers: null, fetchedAt: 0 };
  if (typeof localStorage !== 'undefined') {
    localStorage.removeItem(TURN_STORAGE_KEY);
  }
}

export function extractCandidateType(candidateStr) {
  if (typeof candidateStr !== 'string') return null;
  const match = candidateStr.match(/\btyp\s+(host|srflx|prflx|relay)\b/i);
  return match ? match[1].toLowerCase() : null;
}

function deduplicateIceServers(servers) {
  const seen = new Set();
  const out = [];
  for (const item of servers) {
    if (!item || !item.urls) continue;
    const key = `${JSON.stringify(item.urls)}|${item.username || ''}|${item.credential || ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}

export async function generateStaticAuthOpenRelayServers() {
  const root = getRoot();
  const subtle = root.crypto && root.crypto.subtle ? root.crypto.subtle : null;
  if (!subtle || typeof TextEncoder === 'undefined' || typeof root.btoa !== 'function') {
    return [];
  }
  try {
    const expiry = Math.floor(Date.now() / 1000) + 86400;
    const username = `${expiry}:couplegoal`;
    const enc = new TextEncoder();
    const key = await subtle.importKey(
      'raw',
      enc.encode('openrelayprojectsecret'),
      { name: 'HMAC', hash: 'SHA-1' },
      false,
      ['sign']
    );
    const sig = await subtle.sign('HMAC', key, enc.encode(username));
    const bytes = new Uint8Array(sig);
    let bin = '';
    for (let i = 0; i < bytes.length; i++) {
      bin += String.fromCharCode(bytes[i]);
    }
    const credential = getRoot().btoa(bin);
    return [
      { urls: 'turn:staticauth.openrelay.metered.ca:80', username, credential },
      { urls: 'turn:staticauth.openrelay.metered.ca:80?transport=tcp', username, credential },
      { urls: 'turn:staticauth.openrelay.metered.ca:443', username, credential },
      { urls: 'turn:staticauth.openrelay.metered.ca:443?transport=tcp', username, credential },
      { urls: 'turns:staticauth.openrelay.metered.ca:443?transport=tcp', username, credential }
    ];
  } catch (_err) {
    return [];
  }
}

export async function resolveIceServers({ forceRefresh = false, fetchImpl = getRoot().fetch, configOverride = null } = {}) {
  const saved = loadSavedTurnConfig();
  const cfg = configOverride || firebaseConfig || {};
  const apiUrl = saved.turnApiUrl || (typeof cfg.turnApiUrl === 'string' ? cfg.turnApiUrl.trim() : '');
  const customServers = [];

  if (saved.customTurnUrl) {
    const entry = { urls: saved.customTurnUrl };
    if (saved.customTurnUser) entry.username = saved.customTurnUser;
    if (saved.customTurnCredential) entry.credential = saved.customTurnCredential;
    customServers.push(entry);
  }

  if (Array.isArray(cfg.iceServers) && cfg.iceServers.length > 0) {
    customServers.push(...cfg.iceServers);
  }

  let dynamicServers = [];
  let validHttpsApiUrl = '';
  if (apiUrl) {
    try {
      const parsedUrl = new URL(apiUrl);
      if (parsedUrl.protocol === 'https:') {
        validHttpsApiUrl = parsedUrl.toString();
      }
    } catch (_err) {
      // Invalid URL ignored
    }
  }
  if (validHttpsApiUrl && typeof fetchImpl === 'function') {
    const cacheValid =
      !forceRefresh &&
      cachedDynamicIce.url === validHttpsApiUrl &&
      Array.isArray(cachedDynamicIce.servers) &&
      Date.now() - cachedDynamicIce.fetchedAt < ICE_CACHE_TTL_MS;

    if (cacheValid) {
      dynamicServers = cachedDynamicIce.servers;
    } else {
      const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer = controller ? setTimeout(() => controller.abort(), 3500) : null;
      try {
        const res = await fetchImpl(validHttpsApiUrl, controller ? { signal: controller.signal } : undefined);
        if (res.ok) {
          const data = await res.json();
          const list = Array.isArray(data) ? data : (data && Array.isArray(data.iceServers)) ? data.iceServers : [];
          dynamicServers = list.filter((s) => s && s.urls);
          cachedDynamicIce = { url: validHttpsApiUrl, servers: dynamicServers, fetchedAt: Date.now() };
        }
      } catch (_err) {
        // Fallback cleanly to configured / default ICE servers
      } finally {
        if (timer) clearTimeout(timer);
      }
    }
  }

  if (dynamicServers.length > 0 || customServers.length > 0) {
    return deduplicateIceServers([...dynamicServers, ...customServers, ...DEFAULT_STUN_SERVERS]);
  }

  const staticAuthServers = await generateStaticAuthOpenRelayServers();
  return deduplicateIceServers([...DEFAULT_STUN_SERVERS, ...staticAuthServers, ...DEFAULT_PUBLIC_TURN_SERVERS]);
}

export async function runNetworkRelaySelfTest({ timeoutMs = 4500 } = {}) {
  const RTCPC = getRoot().RTCPeerConnection;
  if (!RTCPC) {
    throw new Error('WebRTC is not supported in this browser.');
  }
  const saved = loadSavedTurnConfig();
  const hasCustomTurn = Boolean(
    saved.turnApiUrl ||
      saved.customTurnUrl ||
      firebaseConfig.turnApiUrl ||
      (Array.isArray(firebaseConfig.iceServers) && firebaseConfig.iceServers.length > 0)
  );
  const iceServers = await resolveIceServers({ forceRefresh: true });
  const pc = new RTCPC({ iceServers, iceCandidatePoolSize: 1 });
  const counts = { host: 0, srflx: 0, relay: 0, prflx: 0 };
  const errors = [];
  let authErrors = 0;

  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { pc.close(); } catch (_err) { /* ignore */ }
      resolve({
        ok: counts.relay > 0,
        hostCount: counts.host,
        srflxCount: counts.srflx,
        relayCount: counts.relay,
        authErrors,
        errors,
        hasCustomTurn
      });
    };

    const timer = setTimeout(finish, timeoutMs);

    pc.onicecandidate = (e) => {
      if (!e.candidate) {
        finish();
        return;
      }
      const typ = extractCandidateType(e.candidate.candidate);
      if (typ && typ in counts) {
        counts[typ] += 1;
      }
    };

    pc.onicecandidateerror = (e) => {
      const code = (e && e.errorCode) || 0;
      if (code === 401 || code === 403 || code === 701) {
        authErrors += 1;
      }
      if (code && errors.length < 4) {
        errors.push(`${code}${e && e.errorText ? `: ${e.errorText}` : ''}`);
      }
    };

    pc.onicegatheringstatechange = () => {
      if (pc.iceGatheringState === 'complete') {
        finish();
      }
    };

    pc.createDataChannel('relay-probe');
    pc.createOffer()
      .then((offer) => pc.setLocalDescription(offer))
      .catch((err) => {
        errors.push((err && err.message) || 'ICE probe failed');
        finish();
      });
  });
}

export class PartnerCallManager {
  constructor({
    sendSignal,
    onStatusChange,
    onRemoteStream,
    onLocalStream,
    onIncomingCall,
    onCallEnded,
    onConnectionIssue = null,
    onEncryptionReady = null,
    onPeerMediaState = null,
    getIsPolitePeer = null,
    fetchImpl = getRoot().fetch
  }) {
    this.sendSignal = sendSignal;
    this.onStatusChange = onStatusChange;
    this.onRemoteStream = onRemoteStream;
    this.onLocalStream = onLocalStream;
    this.onIncomingCall = onIncomingCall;
    this.onCallEnded = onCallEnded;
    this.onConnectionIssue = onConnectionIssue;
    this.onEncryptionReady = onEncryptionReady;
    this.onPeerMediaState = onPeerMediaState;
    this.getIsPolitePeer = typeof getIsPolitePeer === 'function' ? getIsPolitePeer : () => false;
    this.fetchImpl = fetchImpl;

    this.pc = null;
    this.dataChannel = null;
    this.localStream = null;
    this.remoteStream = null;
    this.pendingIce = [];
    this.pendingOutgoingIce = [];
    this.descriptionSent = false;
    this.callActive = false;
    this.isVideoCall = false;
    this.isOfferer = false;
    this.callId = null;
    this.incomingCallId = null;
    this.micMuted = false;
    this.camMuted = false;
    this.facingMode = 'user';
    this.signalQueue = Promise.resolve();
    this.sendQueue = Promise.resolve();

    this.ecdhKeyPair = null;
    this.localPubKeyB64 = null;
    this.remotePubKeyB64 = null;
    this.e2eeAesKey = null;
    this.safetyCode = null;
    this.localDtlsFingerprint = null;
    this.remoteDtlsFingerprint = null;
    this.peerMediaState = { micMuted: false, camMuted: false, isVideoCall: false };
    this.pendingCameraRenegotiate = false;
    this._audioRecoveryInFlight = false;

    this.localCandidateTypes = new Set();
    this.remoteCandidateTypes = new Set();
    this.turnAuthErrors = 0;
    this.iceRestartCount = 0;
    this.iceWatchdogTimer = null;
    this.disconnectTimer = null;
  }

  _resetE2eeState() {
    this.ecdhKeyPair = null;
    this.localPubKeyB64 = null;
    this.remotePubKeyB64 = null;
    this.e2eeAesKey = null;
    this.safetyCode = null;
    this.localDtlsFingerprint = null;
    this.remoteDtlsFingerprint = null;
    this.peerMediaState = { micMuted: false, camMuted: false, isVideoCall: false };
  }

  async _ensureEcdhKeys() {
    if (this.localPubKeyB64 && this.ecdhKeyPair) return this.localPubKeyB64;
    const generated = await generateCallEcdhKeyPair();
    if (generated) {
      this.ecdhKeyPair = generated.keyPair;
      this.localPubKeyB64 = generated.publicKeyB64;
    }
    return this.localPubKeyB64;
  }

  async _ingestRemoteEcdhKey(remotePubB64) {
    if (!remotePubB64 || typeof remotePubB64 !== 'string') return;
    const changed = this.remotePubKeyB64 !== remotePubB64;
    this.remotePubKeyB64 = remotePubB64;
    if ((changed || !this.e2eeAesKey) && this.ecdhKeyPair) {
      this.e2eeAesKey = await deriveSharedAesGcmKey(this.ecdhKeyPair.privateKey, remotePubB64);
    }
    await this._refreshEncryptionDetails();
  }

  async _refreshEncryptionDetails() {
    const canCompute = Boolean(this.localPubKeyB64 && this.remotePubKeyB64) || Boolean(this.localDtlsFingerprint && this.remoteDtlsFingerprint);
    if (canCompute) {
      this.safetyCode = await computeE2eeSafetyCode({
        callId: this.callId || '',
        localPubB64: this.localPubKeyB64 || '',
        remotePubB64: this.remotePubKeyB64 || '',
        localFingerprint: this.localDtlsFingerprint || '',
        remoteFingerprint: this.remoteDtlsFingerprint || ''
      });
    }
    if (this.onEncryptionReady) {
      this.onEncryptionReady(this.getEncryptionInfo());
    }
  }

  getEncryptionInfo() {
    const ecdhVerified = Boolean(this.e2eeAesKey && this.localPubKeyB64 && this.remotePubKeyB64);
    const dtlsActive = Boolean(this.localDtlsFingerprint && this.remoteDtlsFingerprint);
    return {
      active: Boolean(this.callActive),
      dtlsActive,
      ecdhVerified,
      safetyCode: this.safetyCode,
      cipher: ecdhVerified
        ? 'DTLS-SRTP + ECDH P-256 (AES-256-GCM)'
        : 'DTLS-SRTP (Peer-to-Peer Encrypted)'
    };
  }

  _attachDataChannel(dc) {
    if (!dc) return;
    this.dataChannel = dc;
    dc.onopen = () => {
      this._sendMediaState();
    };
    dc.onmessage = async (event) => {
      try {
        const msg = await decryptE2eeControlPayload(this.e2eeAesKey, event.data, {
          requireEncryption: Boolean(this.e2eeAesKey || this.remotePubKeyB64)
        });
        if (!msg || typeof msg !== 'object') return;
        if (msg.type === 'media_state') {
          this.peerMediaState = {
            micMuted: Boolean(msg.micMuted),
            camMuted: Boolean(msg.camMuted),
            isVideoCall: Boolean(msg.isVideoCall)
          };
          if (this.onPeerMediaState) {
            this.onPeerMediaState({ ...this.peerMediaState });
          }
        }
      } catch (_err) {
        // Ignore malformed or out-of-sync control message
      }
    };
    dc.onclose = () => {
      if (this.dataChannel === dc) this.dataChannel = null;
    };
  }

  async _sendMediaState() {
    if (!this.dataChannel || this.dataChannel.readyState !== 'open') return;
    try {
      const payload = await encryptE2eeControlPayload(this.e2eeAesKey, {
        type: 'media_state',
        micMuted: Boolean(this.micMuted),
        camMuted: Boolean(this.camMuted),
        isVideoCall: Boolean(this.isVideoCall)
      });
      this.dataChannel.send(payload);
    } catch (_err) {
      // Non-fatal
    }
  }

  _newCallId() {
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  }

  _enqueueSend(signalType, payload) {
    const task = this.sendQueue.then(() => this.sendSignal(signalType, payload));
    this.sendQueue = task.catch(() => {});
    return task;
  }

  _flushOutgoingIce() {
    while (this.pendingOutgoingIce.length > 0) {
      const cand = this.pendingOutgoingIce.shift();
      this._enqueueSend('ice', { ...cand, callId: this.callId }).catch(() => {});
    }
  }

  _clearTimers() {
    if (this.iceWatchdogTimer) {
      clearTimeout(this.iceWatchdogTimer);
      this.iceWatchdogTimer = null;
    }
    if (this.disconnectTimer) {
      clearTimeout(this.disconnectTimer);
      this.disconnectTimer = null;
    }
  }

  _scheduleIceWatchdog() {
    if (this.iceWatchdogTimer) clearTimeout(this.iceWatchdogTimer);
    // Offset polite vs impolite watchdog timers so both sides do not emit colliding ICE-restart offers
    const delayMs = this.getIsPolitePeer() ? 18000 : 10000;
    this.iceWatchdogTimer = setTimeout(() => {
      if (!this.pc || !this.callActive) return;
      const st = this.pc.iceConnectionState;
      if (st === 'new' || st === 'checking') {
        this._attemptAutoRecovery('Cross-network connection taking long — retrying via relay...');
      }
    }, delayMs);
    if (this.iceWatchdogTimer && typeof this.iceWatchdogTimer.unref === 'function') {
      this.iceWatchdogTimer.unref();
    }
  }

  _scheduleDisconnectRecovery() {
    if (this.disconnectTimer) clearTimeout(this.disconnectTimer);
    this.disconnectTimer = setTimeout(() => {
      if (!this.pc || !this.callActive) return;
      const st = this.pc.iceConnectionState;
      if (st === 'disconnected' || st === 'failed') {
        this._attemptAutoRecovery('Network changed — reconnecting call...');
      }
    }, 3500);
    if (this.disconnectTimer && typeof this.disconnectTimer.unref === 'function') {
      this.disconnectTimer.unref();
    }
  }

  async _attemptAutoRecovery(statusMsg) {
    if (!this.callActive || !this.localStream) return;
    const noRelay = !this.localCandidateTypes.has('relay') && !this.remoteCandidateTypes.has('relay');
    if (noRelay && this.iceRestartCount >= 1) {
      this._reportCrossNetworkFailure();
      return;
    }
    if (this.iceRestartCount >= 2) {
      this._reportCrossNetworkFailure();
      return;
    }
    this.iceRestartCount += 1;
    if (noRelay && this.onConnectionIssue) {
      this.onConnectionIssue({
        failed: true,
        noRelay: true,
        turnAuthErrors: this.turnAuthErrors,
        localTypes: [...this.localCandidateTypes],
        remoteTypes: [...this.remoteCandidateTypes]
      });
    }
    this.onStatusChange(
      noRelay
        ? 'No TURN relay reachable — retrying ICE (tap Relay to configure TURN)...'
        : statusMsg
    );
    const useForceRelay = this.iceRestartCount >= 2 && this.localCandidateTypes.has('relay');
    try {
      await this.retryConnection({ forceRelay: useForceRelay });
    } catch (_err) {
      this._reportCrossNetworkFailure();
    }
  }

  _reportCrossNetworkFailure() {
    const noRelay = !this.localCandidateTypes.has('relay') && !this.remoteCandidateTypes.has('relay');
    const msg = noRelay || this.turnAuthErrors > 0
      ? 'Cross-network blocked: TURN relay unavailable — tap Relay Setup or Retry'
      : 'Connection failed across networks — tap Retry Call';
    this.onStatusChange(msg);
    if (this.onConnectionIssue) {
      this.onConnectionIssue({
        failed: true,
        noRelay,
        turnAuthErrors: this.turnAuthErrors,
        localTypes: [...this.localCandidateTypes],
        remoteTypes: [...this.remoteCandidateTypes]
      });
    }
  }

  async _updateConnectedTransportLabel(pc) {
    try {
      if (typeof pc.getStats !== 'function') {
        this.onStatusChange('Connected • DTLS-SRTP Encrypted');
        return;
      }
      const stats = await pc.getStats();
      let selectedPair = null;
      const candidates = new Map();
      stats.forEach((report) => {
        if (report.type === 'local-candidate' || report.type === 'remote-candidate') {
          candidates.set(report.id, report);
        } else if (report.type === 'candidate-pair' && (report.nominated || report.state === 'succeeded')) {
          if (!selectedPair || report.nominated) selectedPair = report;
        }
      });
      if (selectedPair) {
        const local = candidates.get(selectedPair.localCandidateId);
        const remote = candidates.get(selectedPair.remoteCandidateId);
        const viaRelay = (local && local.candidateType === 'relay') || (remote && remote.candidateType === 'relay');
        this.onStatusChange(
          viaRelay ? 'Connected (TURN Relay) • DTLS-SRTP' : 'Connected (Direct P2P) • DTLS-SRTP'
        );
        return;
      }
    } catch (_err) {
      // Ignore stats error
    }
    this.onStatusChange('Connected • DTLS-SRTP Encrypted');
  }

  async startCall({ video }) {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error('Camera/Mic requires HTTPS in your browser.');
    }
    this.resetPeerConnectionOnly();
    this._resetE2eeState();
    this.isVideoCall = Boolean(video);
    this.isOfferer = true;
    this.callId = this._newCallId();
    this.incomingCallId = null;
    this.iceRestartCount = 0;

    await this._ensureEcdhKeys();
    await this.acquireMedia(this.isVideoCall);
    this.callActive = true;
    if (this.onConnectionIssue) this.onConnectionIssue({ failed: false });
    await this._refreshEncryptionDetails();
    this.onStatusChange(this.isVideoCall ? 'Ringing partner (Video)...' : 'Ringing partner (Voice)...');

    try {
      await this._enqueueSend('call_invite', {
        video: this.isVideoCall,
        callId: this.callId,
        ...(this.localPubKeyB64 ? { ecdhPub: this.localPubKeyB64 } : {})
      });
    } catch (err) {
      this.hangup(false);
      throw err;
    }
  }

  async acceptCall({ video }) {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error('Camera/Mic requires HTTPS in your browser.');
    }
    const preservedRemotePub = this.remotePubKeyB64;
    this.resetPeerConnectionOnly();
    this._resetE2eeState();
    this.isVideoCall = Boolean(video);
    this.isOfferer = false;
    this.callId = this.incomingCallId || this._newCallId();
    this.incomingCallId = null;
    this.iceRestartCount = 0;

    await this._ensureEcdhKeys();
    if (preservedRemotePub) {
      await this._ingestRemoteEcdhKey(preservedRemotePub);
    }
    await this.acquireMedia(this.isVideoCall);
    this.callActive = true;
    if (this.onConnectionIssue) this.onConnectionIssue({ failed: false });
    await this._refreshEncryptionDetails();
    this.onStatusChange('Connecting encrypted media...');
    await this._enqueueSend('call_accept', {
      video: this.isVideoCall,
      callId: this.callId,
      ...(this.localPubKeyB64 ? { ecdhPub: this.localPubKeyB64 } : {})
    });
  }

  rejectCall() {
    const targetCallId = this.incomingCallId || this.callId;
    this.incomingCallId = null;
    this._enqueueSend('call_reject', targetCallId ? { callId: targetCallId } : {}).catch(() => {});
    this.onStatusChange('Call declined');
  }

  async _recoverLocalAudioTrack() {
    if (!this.callActive || this._audioRecoveryInFlight) return;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return;
    this._audioRecoveryInFlight = true;
    try {
      let audioStream;
      try {
        audioStream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
          video: false
        });
      } catch (_err) {
        audioStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      }
      const newTrack = audioStream.getAudioTracks()[0];
      if (!newTrack || !this.callActive) return;
      newTrack.enabled = !this.micMuted;
      this._bindAudioTrackRecovery(newTrack);
      if (this.localStream) {
        for (const old of this.localStream.getAudioTracks()) {
          if (typeof this.localStream.removeTrack === 'function') {
            this.localStream.removeTrack(old);
          }
          try { old.stop(); } catch (_e) { /* ignore */ }
        }
        this.localStream.addTrack(newTrack);
      }
      if (this.pc && typeof this.pc.getSenders === 'function') {
        const audioSender = this.pc.getSenders().find((s) => s.track && s.track.kind === 'audio');
        if (audioSender && typeof audioSender.replaceTrack === 'function') {
          await audioSender.replaceTrack(newTrack);
        } else {
          this.pc.addTrack(newTrack, this.localStream);
        }
      }
      this.onLocalStream(this.localStream, this.isVideoCall && !this.camMuted);
    } catch (_err) {
      // Ignore recovery failure if browser revoked mic
    } finally {
      this._audioRecoveryInFlight = false;
    }
  }

  _bindAudioTrackRecovery(track) {
    if (!track) return;
    track.onended = () => {
      if (this.callActive) {
        this._recoverLocalAudioTrack();
      }
    };
  }

  async acquireMedia(video) {
    if (this.localStream) {
      this.localStream.getTracks().forEach((t) => t.stop());
    }
    this.facingMode = 'user';
    const richAudio = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
    const richVideo = { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' };
    try {
      this.localStream = await navigator.mediaDevices.getUserMedia({
        audio: richAudio,
        video: video ? richVideo : false
      });
    } catch (_err) {
      try {
        // Retry with basic constraints for older iOS Safari / hardware
        this.localStream = await navigator.mediaDevices.getUserMedia({
          audio: true,
          video: video ? true : false
        });
      } catch (fallbackErr) {
        if (video) {
          this.localStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
          this.isVideoCall = false;
          this.onStatusChange('Camera unavailable — switched to Voice');
        } else {
          throw fallbackErr;
        }
      }
    }
    for (const t of this.localStream.getAudioTracks()) {
      t.enabled = true;
      this._bindAudioTrackRecovery(t);
    }
    this.micMuted = false;
    this.camMuted = !this.isVideoCall;
    this.onLocalStream(this.localStream, this.isVideoCall);
  }

  resetPeerConnectionOnly() {
    this._clearTimers();
    this.pendingIce = [];
    this.pendingOutgoingIce = [];
    this.descriptionSent = false;
    this.pendingCameraRenegotiate = false;
    this.localCandidateTypes.clear();
    this.remoteCandidateTypes.clear();
    this.turnAuthErrors = 0;
    if (this.dataChannel) {
      try { this.dataChannel.close(); } catch (_err) { /* ignore */ }
      this.dataChannel = null;
    }
    if (this.pc) {
      this.pc.ontrack = null;
      this.pc.onicecandidate = null;
      this.pc.onicecandidateerror = null;
      this.pc.onconnectionstatechange = null;
      this.pc.oniceconnectionstatechange = null;
      this.pc.onsignalingstatechange = null;
      this.pc.ondatachannel = null;
      this.pc.close();
      this.pc = null;
    }
    this.remoteStream = null;
  }

  _attachLocalTracks(pc) {
    if (!this.localStream || !pc) return;
    const existingIds = new Set(
      typeof pc.getSenders === 'function'
        ? pc.getSenders().map((s) => (s.track ? s.track.id : null)).filter(Boolean)
        : []
    );
    for (const track of this.localStream.getTracks()) {
      if (!existingIds.has(track.id)) {
        pc.addTrack(track, this.localStream);
      }
    }
  }

  _emitRemoteStream() {
    if (!this.remoteStream) return;
    const MS = getRoot().MediaStream;
    const snapshot = typeof MS === 'function' ? new MS(this.remoteStream.getTracks()) : this.remoteStream;
    this.onRemoteStream(snapshot);
  }

  async ensurePeerConnection({ attachLocalTracks = true, iceTransportPolicy = 'all' } = {}) {
    if (this.pc) {
      if (attachLocalTracks) this._attachLocalTracks(this.pc);
      return this.pc;
    }

    const savedTurn = loadSavedTurnConfig();
    const effectiveTransportPolicy = savedTurn.forceRelayOnly ? 'relay' : iceTransportPolicy;
    this._forceRelayOnly = effectiveTransportPolicy === 'relay';
    const iceServers = await resolveIceServers({ fetchImpl: this.fetchImpl });
    const RTCPC = getRoot().RTCPeerConnection;
    const pc = new RTCPC({
      iceServers,
      iceCandidatePoolSize: 2,
      iceTransportPolicy: effectiveTransportPolicy
    });

    const MS = getRoot().MediaStream;
    this.remoteStream = typeof MS === 'function' ? new MS() : { getTracks: () => [], addTrack: () => {} };

    if (attachLocalTracks && this.localStream) {
      this._attachLocalTracks(pc);
    }

    if (this.isOfferer && typeof pc.createDataChannel === 'function') {
      try {
        const dc = pc.createDataChannel('e2ee-ctrl', { ordered: true });
        this._attachDataChannel(dc);
      } catch (_err) {
        // Ignore if environment does not support DataChannel
      }
    }

    pc.ondatachannel = (event) => {
      if (event && event.channel) {
        this._attachDataChannel(event.channel);
      }
    };

    pc.onsignalingstatechange = () => {
      if (this.pc !== pc) return;
      if (pc.signalingState === 'stable' && this.pendingCameraRenegotiate) {
        this.pendingCameraRenegotiate = false;
        this._createAndSendOffer(pc, { iceRestart: false }).catch(() => {});
      }
    };

    pc.ontrack = (event) => {
      const firstStream = event.streams && event.streams[0];
      const tracks = (firstStream && typeof firstStream.getTracks === 'function') ? firstStream.getTracks() : [event.track];
      for (const track of tracks) {
        if (track.kind === 'audio') {
          track.enabled = true;
        }
        if (!this.remoteStream.getTracks().some((t) => t.id === track.id)) {
          this.remoteStream.addTrack(track);
        }
        track.onunmute = () => this._emitRemoteStream();
        track.onmute = () => this._emitRemoteStream();
        track.onended = () => {
          if (this.remoteStream && typeof this.remoteStream.removeTrack === 'function') {
            this.remoteStream.removeTrack(track);
          }
          this._emitRemoteStream();
        };
      }
      this._emitRemoteStream();
    };

    pc.onicecandidate = (event) => {
      if (!event.candidate || !event.candidate.candidate) return;
      const candType = extractCandidateType(event.candidate.candidate);
      if (this._forceRelayOnly && candType !== 'relay') return;
      if (candType) this.localCandidateTypes.add(candType);

      const cand = typeof event.candidate.toJSON === 'function'
        ? event.candidate.toJSON()
        : {
            candidate: event.candidate.candidate,
            sdpMid: event.candidate.sdpMid,
            sdpMLineIndex: event.candidate.sdpMLineIndex,
            usernameFragment: event.candidate.usernameFragment
          };

      if (this.descriptionSent) {
        this._enqueueSend('ice', { ...cand, callId: this.callId }).catch(() => {});
      } else {
        this.pendingOutgoingIce.push(cand);
      }
    };

    pc.onicecandidateerror = (event) => {
      const code = (event && event.errorCode) || 0;
      if (code === 401 || code === 403 || code === 701) {
        this.turnAuthErrors += 1;
      }
    };

    pc.oniceconnectionstatechange = () => {
      if (this.pc !== pc) return;
      const iceState = pc.iceConnectionState;
      if (iceState === 'connected' || iceState === 'completed') {
        this._clearTimers();
        this.iceRestartCount = 0;
        if (this.onConnectionIssue) this.onConnectionIssue({ failed: false });
        this._refreshEncryptionDetails();
        this._sendMediaState();
        this._updateConnectedTransportLabel(pc);
      } else if (iceState === 'checking') {
        this.onStatusChange('Connecting across networks...');
        this._scheduleIceWatchdog();
      } else if (iceState === 'disconnected') {
        this.onStatusChange('Network hiccup — reconnecting...');
        this._scheduleDisconnectRecovery();
      } else if (iceState === 'failed') {
        this._clearTimers();
        return this._attemptAutoRecovery('Reconnecting via relay...');
      }
    };

    pc.onconnectionstatechange = () => {
      if (this.pc !== pc) return;
      const st = pc.connectionState;
      if (st === 'connected') {
        this._clearTimers();
        this.iceRestartCount = 0;
        if (this.onConnectionIssue) this.onConnectionIssue({ failed: false });
        this._refreshEncryptionDetails();
        this._sendMediaState();
        this._updateConnectedTransportLabel(pc);
      } else if (st === 'failed') {
        this._clearTimers();
        return this._attemptAutoRecovery('Reconnecting via relay...');
      }
    };

    this.pc = pc;
    return pc;
  }

  async _createAndSendOffer(pc, { iceRestart = false, resetPc = false } = {}) {
    const offer = await pc.createOffer({
      offerToReceiveAudio: true,
      offerToReceiveVideo: true,
      ...(iceRestart ? { iceRestart: true } : {})
    });
    await pc.setLocalDescription(offer);
    const desc = pc.localDescription;
    this.localDtlsFingerprint = extractDtlsFingerprint(desc && desc.sdp) || this.localDtlsFingerprint;
    this.descriptionSent = true;
    await this._enqueueSend('offer', {
      type: desc.type,
      sdp: desc.sdp,
      callId: this.callId,
      ...(this.localPubKeyB64 ? { ecdhPub: this.localPubKeyB64 } : {}),
      ...(resetPc ? { resetPc: true } : {})
    });
    await this._refreshEncryptionDetails();
    this._flushOutgoingIce();
    this._scheduleIceWatchdog();
  }

  async retryConnection({ forceRelay = false } = {}) {
    if (!this.callActive || !this.localStream) return;
    if (this.onConnectionIssue) this.onConnectionIssue({ failed: false });

    if (!forceRelay && this.pc && this.pc.signalingState === 'stable') {
      this.descriptionSent = false;
      this.pendingOutgoingIce = [];
      await this._createAndSendOffer(this.pc, { iceRestart: true, resetPc: false });
      return;
    }

    this.resetPeerConnectionOnly();
    const pc = await this.ensurePeerConnection({
      attachLocalTracks: true,
      iceTransportPolicy: forceRelay ? 'relay' : 'all'
    });
    await this._createAndSendOffer(pc, { iceRestart: false, resetPc: true });
  }

  handleSignal(signalType, payload) {
    // Queue signals strictly in arrival order to avoid SDP/ICE race conditions
    this.signalQueue = this.signalQueue
      .then(() => this._processSignal(signalType, payload))
      .catch((err) => {
        this.onStatusChange(`Call error: ${(err && err.message) || 'Signaling failed'}`);
      });
    return this.signalQueue;
  }

  async _processSignal(signalType, payload) {
    const incomingCallId = (payload && payload.callId) || null;

    if (payload && typeof payload.ecdhPub === 'string' && payload.ecdhPub.length > 256) {
      throw new Error('Invalid E2EE key payload');
    }
    if (signalType === 'call_invite') {
      if (payload && payload.ecdhPub) {
        this.remotePubKeyB64 = payload.ecdhPub;
      }
      if (this.callActive && !this.pc) {
        // Simultaneous call glare: polite peer auto-accepts; impolite peer stays caller
        if (this.getIsPolitePeer()) {
          this.incomingCallId = incomingCallId;
          await this.acceptCall({ video: this.isVideoCall });
        }
        return;
      }
      this.incomingCallId = incomingCallId;
      this.onIncomingCall({ video: Boolean(payload && payload.video) });
      return;
    }

    if (signalType === 'call_reject') {
      if (incomingCallId && this.callId && incomingCallId !== this.callId) return;
      this.onStatusChange('Partner declined the call');
      this.hangup(false);
      return;
    }

    if (signalType === 'call_end') {
      if (incomingCallId && this.callId && incomingCallId !== this.callId) return;
      this.onStatusChange('Partner ended the call');
      this.hangup(false);
      return;
    }

    if (signalType === 'call_accept') {
      if (incomingCallId && this.callId && incomingCallId !== this.callId) return;
      if (!this.localStream) return;
      if (payload && payload.ecdhPub) {
        await this._ingestRemoteEcdhKey(payload.ecdhPub);
      }
      this.isOfferer = true;
      const pc = await this.ensurePeerConnection({ attachLocalTracks: true });
      await this._createAndSendOffer(pc, { iceRestart: false });
      return;
    }

    if (signalType === 'offer' && payload) {
      if (typeof payload.sdp !== 'string' || payload.sdp.length > 65536) return;
      if (!this.localStream) return;
      if (incomingCallId && this.callId && incomingCallId !== this.callId) {
        if (this.pc) return;
        this.callId = incomingCallId;
      } else if (!this.callId && incomingCallId) {
        this.callId = incomingCallId;
      }

      if (payload.ecdhPub) {
        await this._ingestRemoteEcdhKey(payload.ecdhPub);
      }
      this.remoteDtlsFingerprint = extractDtlsFingerprint(payload.sdp) || this.remoteDtlsFingerprint;

      if (payload.resetPc && this.pc) {
        this.resetPeerConnectionOnly();
      }
      const pc = await this.ensurePeerConnection({ attachLocalTracks: false });
      if (pc.signalingState !== 'stable') {
        if (!this.getIsPolitePeer()) {
          return;
        }
        await pc.setLocalDescription({ type: 'rollback' });
      }

      const RTCSess = getRoot().RTCSessionDescription;
      const remoteDesc = RTCSess ? new RTCSess({ type: payload.type, sdp: payload.sdp }) : { type: payload.type, sdp: payload.sdp };
      await pc.setRemoteDescription(remoteDesc);
      this._attachLocalTracks(pc);
      await this.flushPendingIce();

      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      const desc = pc.localDescription;
      this.localDtlsFingerprint = extractDtlsFingerprint(desc && desc.sdp) || this.localDtlsFingerprint;
      this.descriptionSent = true;
      await this._enqueueSend('answer', {
        type: desc.type,
        sdp: desc.sdp,
        callId: this.callId,
        ...(this.localPubKeyB64 ? { ecdhPub: this.localPubKeyB64 } : {})
      });
      await this._refreshEncryptionDetails();
      this._flushOutgoingIce();
      this._scheduleIceWatchdog();
      return;
    }

    if (signalType === 'answer' && payload && this.pc) {
      if (typeof payload.sdp !== 'string' || payload.sdp.length > 65536) return;
      if (incomingCallId && this.callId && incomingCallId !== this.callId) return;
      if (payload.ecdhPub) {
        await this._ingestRemoteEcdhKey(payload.ecdhPub);
      }
      this.remoteDtlsFingerprint = extractDtlsFingerprint(payload.sdp) || this.remoteDtlsFingerprint;
      if (this.pc.signalingState === 'have-local-offer') {
        const RTCSess = getRoot().RTCSessionDescription;
        const remoteDesc = RTCSess ? new RTCSess({ type: payload.type, sdp: payload.sdp }) : { type: payload.type, sdp: payload.sdp };
        await this.pc.setRemoteDescription(remoteDesc);
        await this.flushPendingIce();
        await this._refreshEncryptionDetails();
      }
      return;
    }

    if (signalType === 'ice' && payload) {
      if (incomingCallId && this.callId && incomingCallId !== this.callId) return;
      if (typeof payload.candidate !== 'string' || !payload.candidate || payload.candidate.length > 2048) return;
      const rType = extractCandidateType(payload.candidate);
      if (rType) this.remoteCandidateTypes.add(rType);

      if (this.pc && this.pc.remoteDescription) {
        const RTCIce = getRoot().RTCIceCandidate;
        const candObj = RTCIce ? new RTCIce(payload) : payload;
        await this.pc.addIceCandidate(candObj).catch(() => {});
      } else {
        this.pendingIce.push(payload);
      }
    }
  }

  async flushPendingIce() {
    const RTCIce = getRoot().RTCIceCandidate;
    while (this.pendingIce.length > 0 && this.pc) {
      const cand = this.pendingIce.shift();
      if (!cand || !cand.candidate) continue;
      const candObj = RTCIce ? new RTCIce(cand) : cand;
      await this.pc.addIceCandidate(candObj).catch(() => {});
    }
  }

  toggleMic() {
    if (!this.localStream) return this.micMuted;
    const audioTracks = this.localStream.getAudioTracks();
    if (audioTracks.length === 0) {
      this._recoverLocalAudioTrack();
      return this.micMuted;
    }
    this.micMuted = !this.micMuted;
    for (const t of audioTracks) {
      t.enabled = !this.micMuted;
    }
    this._sendMediaState();
    return this.micMuted;
  }

  toggleCam() {
    if (!this.localStream) return this.camMuted;
    const videoTracks = this.localStream.getVideoTracks();
    if (videoTracks.length === 0) return true;
    this.camMuted = !this.camMuted;
    for (const t of videoTracks) {
      t.enabled = !this.camMuted;
    }
    this.onLocalStream(this.localStream, !this.camMuted);
    this._sendMediaState();
    return this.camMuted;
  }

  async toggleOrEnableCam() {
    if (!this.localStream) return true;
    const videoTracks = this.localStream.getVideoTracks();
    if (videoTracks.length > 0) {
      return this.toggleCam();
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error('Camera requires HTTPS in your browser.');
    }
    let camStream;
    try {
      camStream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: this.facingMode }
      });
    } catch (_err) {
      camStream = await navigator.mediaDevices.getUserMedia({ video: true });
    }
    const vTrack = camStream.getVideoTracks()[0];
    if (!vTrack) throw new Error('No camera track available');
    this.localStream.addTrack(vTrack);
    this.isVideoCall = true;
    this.camMuted = false;
    if (this.pc) {
      this.pc.addTrack(vTrack, this.localStream);
      if (this.pc.signalingState === 'stable') {
        await this._createAndSendOffer(this.pc, { iceRestart: false });
      } else {
        this.pendingCameraRenegotiate = true;
      }
    }
    this._sendMediaState();
    this.onLocalStream(this.localStream, true);
    return false;
  }

  async switchCamera() {
    if (!this.localStream || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error('Camera switching unavailable.');
    }
    const videoTracks = this.localStream.getVideoTracks();
    if (videoTracks.length === 0) {
      await this.toggleOrEnableCam();
      return this.facingMode;
    }
    const nextFacing = this.facingMode === 'user' ? 'environment' : 'user';
    let camStream;
    try {
      camStream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: { exact: nextFacing } }
      });
    } catch (_err) {
      camStream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: nextFacing }
      });
    }
    const newTrack = camStream.getVideoTracks()[0];
    if (!newTrack) throw new Error('Could not switch camera');
    newTrack.enabled = !this.camMuted;
    this.facingMode = nextFacing;

    for (const old of videoTracks) {
      if (typeof this.localStream.removeTrack === 'function') {
        this.localStream.removeTrack(old);
      }
      try { old.stop(); } catch (_e) { /* ignore */ }
    }
    this.localStream.addTrack(newTrack);

    if (this.pc && typeof this.pc.getSenders === 'function') {
      const videoSender = this.pc.getSenders().find((s) => s.track && s.track.kind === 'video');
      if (videoSender && typeof videoSender.replaceTrack === 'function') {
        await videoSender.replaceTrack(newTrack);
      }
    }
    this.onLocalStream(this.localStream, !this.camMuted);
    return this.facingMode;
  }

  hangup(notifyPartner = true) {
    const activeCallId = this.callId;
    if (notifyPartner && this.callActive) {
      this._enqueueSend('call_end', activeCallId ? { callId: activeCallId } : {}).catch(() => {});
    }
    this.callActive = false;
    this.callId = null;
    this.incomingCallId = null;
    this.iceRestartCount = 0;
    this._resetE2eeState();
    this.resetPeerConnectionOnly();
    if (this.localStream) {
      this.localStream.getTracks().forEach((t) => t.stop());
      this.localStream = null;
    }
    if (this.onConnectionIssue) this.onConnectionIssue({ failed: false });
    if (this.onEncryptionReady) this.onEncryptionReady(this.getEncryptionInfo());
    this.onCallEnded();
  }
}

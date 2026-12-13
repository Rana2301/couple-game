import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { createRoomService, ServiceError } from './roomService.js';
import { hashIp } from './security.js';

initializeApp();
const db = getFirestore();
const authAdmin = getAuth();
const service = createRoomService({ db, authAdmin });

function requireAuth(request) {
  if (!request.auth || !request.auth.uid) {
    throw new HttpsError('unauthenticated', 'Please sign in first.');
  }
  return request.auth.uid;
}

function getReqIpHash(request) {
  const rawIp = request.rawRequest?.ip || request.rawRequest?.headers?.['x-forwarded-for'] || '';
  return hashIp(String(rawIp).split(',')[0].trim());
}

function wrap(handler) {
  return onCall({ region: 'us-central1', cors: true }, async (request) => {
    try {
      return await handler(request);
    } catch (err) {
      if (err instanceof HttpsError) throw err;
      if (err instanceof ServiceError) {
        throw new HttpsError(err.code, err.message);
      }
      console.error('Unhandled function error:', err?.message || err);
      throw new HttpsError('internal', 'An unexpected error occurred.');
    }
  });
}

export const registerProfile = wrap(async (request) => {
  const uid = requireAuth(request);
  return service.registerProfile({
    uid,
    usernameRaw: request.data?.username,
    displayNameRaw: request.data?.displayName,
    ipHash: getReqIpHash(request)
  });
});

export const loginAudit = wrap(async (request) => {
  const uid = requireAuth(request);
  return service.loginAudit({
    uid,
    ipHash: getReqIpHash(request)
  });
});

export const createRoom = wrap(async (request) => {
  const uid = requireAuth(request);
  return service.createRoom({
    uid,
    gameType: request.data?.gameType,
    passcode: request.data?.passcode,
    ipHash: getReqIpHash(request)
  });
});

export const joinRoom = wrap(async (request) => {
  const uid = requireAuth(request);
  return service.joinRoom({
    uid,
    hostIdRaw: request.data?.hostId,
    passcode: request.data?.passcode,
    ipHash: getReqIpHash(request)
  });
});

export const switchGame = wrap(async (request) => {
  const uid = requireAuth(request);
  return service.switchGame({
    uid,
    gameType: request.data?.gameType,
    ipHash: getReqIpHash(request)
  });
});

export const gameAction = wrap(async (request) => {
  const uid = requireAuth(request);
  return service.gameAction({
    uid,
    action: request.data?.action
  });
});

export const leaveRoom = wrap(async (request) => {
  const uid = requireAuth(request);
  return service.leaveRoom({
    uid,
    ipHash: getReqIpHash(request)
  });
});

export const revokeAllSessions = wrap(async (request) => {
  const uid = requireAuth(request);
  return service.revokeAllSessions({
    uid,
    ipHash: getReqIpHash(request)
  });
});

export const deleteMyAccount = wrap(async (request) => {
  const uid = requireAuth(request);
  return service.deleteMyAccount({
    uid,
    ipHash: getReqIpHash(request)
  });
});

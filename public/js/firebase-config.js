// Firebase Web App config for project: couple-goal-8b073
export const firebaseConfig = {
  apiKey: 'AIzaSyDcCBnvyLyav1OuCaQNarszHENBp_6oKhI',
  authDomain: 'couple-goal-8b073.firebaseapp.com',
  projectId: 'couple-goal-8b073',
  storageBucket: 'couple-goal-8b073.firebasestorage.app',
  messagingSenderId: '563452310394',
  appId: '1:563452310394:web:87fd31dbe295c1816e9cc3',
  measurementId: 'G-M4N6JYQE4Z',
  // Optional private TURN relay for strict mobile/NAT networks (e.g. free 20GB/mo at metered.ca/tools/openrelay):
  turnApiUrl: '',
  iceServers: []
};

export function isFirebaseConfigured() {
  return Boolean(
    firebaseConfig.apiKey &&
      !firebaseConfig.apiKey.startsWith('PASTE_YOUR_') &&
      firebaseConfig.appId &&
      !firebaseConfig.appId.startsWith('PASTE_YOUR_')
  );
}

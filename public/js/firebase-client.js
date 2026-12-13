import { firebaseConfig, isFirebaseConfigured } from './firebase-config.js?v=20261205-21';

var fb = typeof window !== 'undefined' ? window.firebase : null;
var app = null;
var auth = null;
var db = null;
var analytics = null;
var initError = null;

if (fb && isFirebaseConfigured()) {
  try {
    app = fb.apps && fb.apps.length ? fb.app() : fb.initializeApp(firebaseConfig);
    auth = app.auth();
    db = app.firestore();
  } catch (err) {
    initError = err && err.message ? err.message : 'Firebase initialization failed';
  }
}

export function getFirebaseServices() {
  return {
    app: app,
    auth: auth,
    db: db,
    analytics: analytics,
    configured: Boolean(isFirebaseConfigured() && auth && db),
    initError: initError
  };
}

function wrapDocSnap(snap) {
  return {
    id: snap.id,
    ref: snap.ref,
    exists: function () {
      return Boolean(snap.exists);
    },
    data: function () {
      return snap.data();
    }
  };
}

function wrapQuerySnap(snap) {
  return {
    empty: snap.empty,
    size: snap.size,
    docs: snap.docs.map(wrapDocSnap),
    docChanges: function () {
      return snap.docChanges().map(function (c) {
        return {
          type: c.type,
          doc: wrapDocSnap(c.doc),
          oldIndex: c.oldIndex,
          newIndex: c.newIndex
        };
      });
    }
  };
}

export function createUserWithEmailAndPassword(authInst, email, password) {
  return authInst.createUserWithEmailAndPassword(email, password);
}

export function signInWithEmailAndPassword(authInst, email, password) {
  return authInst.signInWithEmailAndPassword(email, password);
}

export function signOut(authInst) {
  return authInst.signOut();
}

export function onAuthStateChanged(authInst, callback) {
  return authInst.onAuthStateChanged(callback);
}

export function doc(parent) {
  var cur = parent;
  var len = arguments.length;
  if (len <= 1) {
    return cur.doc();
  }
  for (var i = 1; i < len; i += 2) {
    var colName = arguments[i];
    var docId = arguments[i + 1];
    cur = docId !== undefined ? cur.collection(colName).doc(docId) : cur.collection(colName).doc();
  }
  return cur;
}

export function collection(parent) {
  var cur = parent;
  var len = arguments.length;
  for (var i = 1; i < len; i += 2) {
    var colName = arguments[i];
    var docId = arguments[i + 1];
    cur = cur.collection(colName);
    if (docId !== undefined) {
      cur = cur.doc(docId);
    }
  }
  return cur;
}

export function orderBy(field, dir) {
  return { _qType: 'orderBy', field: field, dir: dir || 'asc' };
}

export function limit(n) {
  return { _qType: 'limit', n: n };
}

export function query(baseRef) {
  var cur = baseRef;
  for (var i = 1; i < arguments.length; i++) {
    var c = arguments[i];
    if (!c) continue;
    if (c._qType === 'orderBy') {
      cur = cur.orderBy(c.field, c.dir);
    } else if (c._qType === 'limit') {
      cur = cur.limit(c.n);
    }
  }
  return cur;
}

export function onSnapshot(refOrQuery, onNext, onError) {
  var wrappedNext = function (snap) {
    if (snap && Array.isArray(snap.docs)) {
      onNext(wrapQuerySnap(snap));
    } else {
      onNext(wrapDocSnap(snap));
    }
  };
  if (typeof onError === 'function') {
    return refOrQuery.onSnapshot(wrappedNext, onError);
  }
  return refOrQuery.onSnapshot(wrappedNext);
}

export function getDoc(docRef) {
  return docRef.get().then(wrapDocSnap);
}

export function getDocs(colOrQuery) {
  return colOrQuery.get().then(wrapQuerySnap);
}

export function setDoc(docRef, data, opts) {
  return opts ? docRef.set(data, opts) : docRef.set(data);
}

export function updateDoc(docRef, data) {
  return docRef.update(data);
}

export function addDoc(colRef, data) {
  return colRef.add(data);
}

export function deleteDoc(docRef) {
  return docRef.delete();
}

export function runTransaction(dbInst, updateFn) {
  return dbInst.runTransaction(function (tx) {
    var wrappedTx = {
      get: function (ref) {
        return tx.get(ref).then(wrapDocSnap);
      },
      set: function (ref, data, opts) {
        return opts ? tx.set(ref, data, opts) : tx.set(ref, data);
      },
      update: function (ref, data) {
        return tx.update(ref, data);
      },
      delete: function (ref) {
        return tx.delete(ref);
      }
    };
    return updateFn(wrappedTx);
  });
}

export function writeBatch(dbInst) {
  return dbInst.batch();
}

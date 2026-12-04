const fs = require('fs');
const path = require('path');
const admin = require('firebase-admin');

let db = null;
let firebaseReady = false;
let projectId = null;
let initError = null;

function initFirebase() {
  if (firebaseReady && db) {
    return { db, firebaseReady, projectId, initError };
  }

  try {
    const rawPath = process.env.FIREBASE_SERVICE_ACCOUNT_PATH || './serviceAccountKey.json';
    const resolvedPath = path.isAbsolute(rawPath)
      ? rawPath
      : path.resolve(__dirname, '..', rawPath);

    if (!fs.existsSync(resolvedPath)) {
      initError = `Service account file not found at ${resolvedPath}`;
      console.warn(`[Firebase] ${initError}`);
      return { db: null, firebaseReady: false, projectId: null, initError };
    }

    const serviceAccount = JSON.parse(fs.readFileSync(resolvedPath, 'utf8'));
    projectId = serviceAccount.project_id || null;

    if (admin.apps.length === 0) {
      admin.initializeApp({
        credential: admin.credential.cert(serviceAccount),
      });
    }

    db = admin.firestore();
    firebaseReady = true;
    initError = null;
    console.log(`[Firebase] Connected to Firestore project: ${projectId}`);
  } catch (err) {
    initError = err && err.message ? err.message : String(err);
    firebaseReady = false;
    db = null;
    console.error('[Firebase] Initialization failed:', initError);
  }

  return { db, firebaseReady, projectId, initError };
}

function getFirestoreDb() {
  return db;
}

function isFirebaseReady() {
  return firebaseReady;
}

function getFirebaseInfo() {
  return {
    ready: firebaseReady,
    projectId,
    error: initError,
  };
}

module.exports = {
  initFirebase,
  getFirestoreDb,
  isFirebaseReady,
  getFirebaseInfo,
};

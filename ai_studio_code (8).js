// admin-firebase.js — CashOrbit Admin App Firebase Modular SDK (v10)
import { initializeApp, getApps } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getAuth,
  signInWithEmailAndPassword,
  onAuthStateChanged,
  signOut
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  getDatabase,
  ref,
  get,
  set,
  update,
  push,
  remove,
  onValue,
  query,
  limitToLast,
  runTransaction,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js";

/**
 * Replace placeholders with your Firebase Project Config & your manually created Admin UID.
 * NEVER hardcode the admin password in JavaScript.
 */
export const ADMIN_UID = "YOUR_ADMIN_FIREBASE_UID";

export const firebaseConfig = {
  apiKey: "YOUR_FIREBASE_API_KEY",
  authDomain: "YOUR_FIREBASE_PROJECT_ID.firebaseapp.com",
  databaseURL: "https://YOUR_FIREBASE_PROJECT_ID-default-rtdb.firebaseio.com",
  projectId: "YOUR_FIREBASE_PROJECT_ID",
  storageBucket: "YOUR_FIREBASE_PROJECT_ID.appspot.com",
  messagingSenderId: "YOUR_MESSAGING_SENDER_ID",
  appId: "YOUR_FIREBASE_APP_ID"
};

export function isAdminFirebaseConfigured() {
  return (
    firebaseConfig.apiKey !== "YOUR_FIREBASE_API_KEY" &&
    ADMIN_UID !== "YOUR_ADMIN_FIREBASE_UID"
  );
}

const app = getApps().length ? getApps()[0] : initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getDatabase(app);

/**
 * Records an admin activity entry under /adminLogs/{logId}.
 * NOTE: Client-side audit logs are not tamper-proof without a backend.
 */
export async function logAdminAction(adminUid, action, targetUid = "-", details = "") {
  try {
    const logRef = push(ref(db, "adminLogs"));
    await set(logRef, {
      id: logRef.key,
      adminUid,
      action,
      targetUid,
      details: String(details || "").slice(0, 240),
      createdAt: serverTimestamp()
    });
  } catch (err) {
    console.warn("Admin log write skipped:", err);
  }
}

export {
  auth,
  db,
  signInWithEmailAndPassword,
  onAuthStateChanged,
  signOut,
  ref,
  get,
  set,
  update,
  push,
  remove,
  onValue,
  query,
  limitToLast,
  runTransaction,
  serverTimestamp
};
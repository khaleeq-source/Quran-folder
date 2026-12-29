
import { initializeApp } from "firebase/app";
import { getAuth } from "firebase/auth";
import { getFirestore } from "firebase/firestore";

export const firebaseConfig = {
  apiKey: "AIzaSyCFjhMblxd5GXDZjZainWMc5L4HMjC7OjE",
  authDomain: "surah-al-mulk-test.firebaseapp.com",
  projectId: "surah-al-mulk-test",
  storageBucket: "surah-al-mulk-test.firebasestorage.app",
  messagingSenderId: "333553817073",
  appId: "1:333553817073:web:32668216f77475c5f1a050",
  measurementId: "G-6LGR81EBE4"
};

export const VAPID_PUBLIC_KEY =
  "BOl1EXmtHQII9IC3ti8W0tY6H7LAbPax8Kn0EEi7g2ZfHOPkjFiXhRGBC-kOIorihLEvyQvKaHjEpWU-3nIAy0w";

const app = initializeApp(firebaseConfig);

export const auth = getAuth(app);
export const db = getFirestore(app);
export { app };
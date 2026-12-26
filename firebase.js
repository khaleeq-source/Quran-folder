
import { initializeApp } from "firebase/app";
import { getAuth } from "firebase/auth";
import { getFirestore } from "firebase/firestore";

const firebaseConfig = {
  apiKey: "AIzaSyCFjhMblxd5GXDZjZainWMc5L4HMjC7OjE",
  authDomain: "surah-al-mulk-test.firebaseapp.com",
  projectId: "surah-al-mulk-test",
  storageBucket: "surah-al-mulk-test.firebasestorage.app",
  messagingSenderId: "333553817073",
  appId: "1:333553817073:web:32668216f77475c5f1a050",
  measurementId: "G-6LGR81EBE4"
};

const app = initializeApp(firebaseConfig);

export const auth = getAuth(app);
export const db = getFirestore(app);

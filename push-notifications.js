import { getMessaging, getToken, onMessage, isSupported } from "firebase/messaging";
import { app, auth, db, VAPID_PUBLIC_KEY } from "./firebase.js";
import { doc, setDoc, serverTimestamp } from "firebase/firestore";

export async function enablePushNotifications() {
  try {
    if (!("Notification" in window)) return;

    if (!(await isSupported())) {
      console.log("Push notifications are not supported in this browser.");
      return;
    }

    const permission = await Notification.requestPermission();
    console.log("Notification permission:", permission);

    if (permission !== "granted") {
      console.log("Notification permission was not granted.");
      return;
    }

    const messaging = getMessaging(app);

    const registration = await navigator.serviceWorker.register(
      "/firebase-messaging-sw.js"
    );

    const token = await getToken(messaging, {
      vapidKey: VAPID_PUBLIC_KEY,
      serviceWorkerRegistration: registration
    });

    if (!token || !auth.currentUser) return;

    await setDoc(doc(db, "pushTokens", auth.currentUser.uid), {
      uid: auth.currentUser.uid,
      token,
      updatedAt: serverTimestamp()
    });

    onMessage(messaging, payload => {
      const title = payload.notification?.title || "Surah Al-Mulk Test";
      const body = payload.notification?.body || "You have a new notification.";

      showPushToast(`${title}: ${body}`);
    });

    console.log("Push notifications enabled.");
  } catch (error) {
    console.error("Push notification setup error:", error);
  }
}

function showPushToast(message) {
  const toast = document.getElementById("toast");

  if (toast) {
    toast.textContent = message;
    toast.classList.add("show");
  }
}
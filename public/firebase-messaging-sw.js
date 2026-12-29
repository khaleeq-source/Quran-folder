importScripts("https://www.gstatic.com/firebasejs/13.5.1/firebase-app-compat.js");
importScripts("https://www.gstatic.com/firebasejs/13.5.1/firebase-messaging-compat.js");

firebase.initializeApp({
  apiKey: "AIzaSyCFjhMblxd5GXDZjZainWM5cL4HMjC7OjE",
  authDomain: "surah-al-mulk-test.firebaseapp.com",
  projectId: "surah-al-mulk-test",
  storageBucket: "surah-al-mulk-test.firebasestorage.app",
  messagingSenderId: "333553817073",
  appId: "1:333553817073:web:32668216f77475c5f1a050",
  measurementId: "G-6LGR81EBE4"
});

const messaging = firebase.messaging();

messaging.onBackgroundMessage(payload => {
  const title = payload.notification?.title || "Surah Al-Mulk Test";

  self.registration.showNotification(title, {
    body: payload.notification?.body || "You have a new notification.",
    icon: "/favicon.ico",
    data: payload.data || {}
  });
});

self.addEventListener("notificationclick", event => {
  event.notification.close();

  event.waitUntil(
    clients.openWindow("/")
  );
});
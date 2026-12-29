/* Surah Al-Mulk assessment app — Firebase Authentication + Firestore.
   Student recordings are uploaded to private Supabase Storage and cached in IndexedDB. */
import { auth, db } from "./firebase.js";
import { supabase } from "./supabase.js";
import { enablePushNotifications } from "./push-notifications.js";
import {
  createUserWithEmailAndPassword, signInWithEmailAndPassword,
  signOut, onAuthStateChanged, updateProfile
} from "firebase/auth";
import {
  collection, doc, setDoc, getDoc, getDocs, query, where, orderBy,
  onSnapshot, updateDoc, serverTimestamp
} from "firebase/firestore";
 

const AUDIO_DB_NAME = "almulk_recordings";
const AUDIO_DB_STORE = "recordings";
const QURAN_API = "https://api.quran.com/api/v4";
const AUDIO_BASE = "https://verses.quran.com/Alafasy/mp3/";
const ADMIN_EMAIL = "badmuskhaleedidowu@gmail.com";


let currentUser = null;
let currentRole = null;
let adminReviewAttempt = null;
let adminRecordingUrl = null;
let selectedSection = null;
let currentAttempt = null;
let sectionVerses = [];
let mediaRecorder = null;
let activeStream = null;
let recordedChunks = [];
let recordingBlob = null;
let recordingUrl = null;
let recordingStartedAt = null;
let timerInterval = null;
let elapsedSeconds = 0;
let referenceAudioQueue = [];
let referenceAudioIndex = 0;
let stopStudentTests = null;
let stopAdminTests = null;
let studentTests = [];
let adminTests = [];

const sections = [
  { start: 1, end: 10, label: "Verses 1–10" },
  { start: 11, end: 20, label: "Verses 11–20" },
  { start: 21, end: 30, label: "Verses 21–30" }
];
const $ = id => document.getElementById(id);
function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[char]);
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
}
function showToast(message) {
  const toast = $("toast");
  if (!toast) return;
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => toast.classList.remove("show"), 3200);
}
function setView(name) {
  document.querySelectorAll(".view").forEach(v => v.classList.remove("active"));
  const target = $("view-" + name);
  if (target) target.classList.add("active");
  document.querySelectorAll(".nav-link").forEach(b => b.classList.toggle("active", b.dataset.view === name));
  window.scrollTo({ top: 0, behavior: "smooth" });
  if (name === "dashboard") renderDashboard();
  if (name === "history") renderHistory();
  if (name === "admin") renderAdmin();
}
function stopListeners() {
  if (stopStudentTests) stopStudentTests();
  if (stopAdminTests) stopAdminTests();
  stopStudentTests = stopAdminTests = null;
}
function refreshHeader() {
  const isAdmin = currentRole === "admin";
  $("dashboard-nav").hidden = !currentUser || isAdmin;
  $("history-nav").hidden = !currentUser || isAdmin;
  $("admin-nav").hidden = !isAdmin;
  const actions = $("header-actions");
  if (currentUser) {
    const greeting = isAdmin ? "Administrator" : (currentUser.displayName || currentUser.email || "Student").split(" ")[0];
    actions.innerHTML = `<span class="user-greeting">Hi, ${escapeHtml(greeting)}</span><button class="btn btn-ghost" id="logout-button">Log out</button>`;
    $("logout-button").addEventListener("click", logout);
  } else {
    actions.innerHTML = `<button class="btn btn-ghost" data-view="login">Log in</button><button class="btn btn-gold btn-small" data-view="register">Create account</button>`;
  }
}
async function sendPushNotification(type, testId, uid = "") {
  try {
    const token = await auth.currentUser.getIdToken();

    
    const response = await fetch(
      "/.netlify/functions/send-push-notification",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ type, testId, uid })
      }
    );

    if (!response.ok) {
      throw new Error("Push notification request failed.");
    }

    return await response.json();
  } catch (error) {
    console.error("Push notification error:", error);
  }
}
function studentName() { return currentUser?.displayName || currentUser?.email?.split("@")[0] || "Student"; }

document.addEventListener("click", event => {
  const button = event.target.closest("[data-view]");
  if (!button) return;
  const destination = button.dataset.view;
  if (["dashboard", "history", "test", "result", "admin"].includes(destination) && !currentUser) {
    showToast("Please log in first."); setView("login"); return;
  }
  if (destination === "admin" && currentRole !== "admin") {
    showToast("Administrator access only."); return;
  }
  if (currentRole === "admin" && ["dashboard", "history", "test", "result"].includes(destination)) {
    showToast("Student pages are not available in the admin account."); return;
  }
  setView(destination);
 });

 $("register-form").addEventListener("submit", async event => {
  event.preventDefault();

  const name = $("register-name").value.trim();
  const email = $("register-email").value.trim().toLowerCase();
  const password = $("register-password").value;

  if (name.length < 2) return showToast("Please enter your full name.");
  if (email === ADMIN_EMAIL) return showToast("This email is reserved for the administrator.");
  if (password.length < 6) return showToast("Use a password with at least 6 characters.");

  try {
    const credential = await createUserWithEmailAndPassword(auth, email, password);

    await updateProfile(credential.user, { displayName: name });

    await setDoc(doc(db, "users", credential.user.uid), {
      uid: credential.user.uid,
      name,
      email,
      role: "student",
      createdAt: serverTimestamp()
    });

   await sendPushNotification(
  "new_registration",
  "",
  credential.user.uid
);
console.log("Registration notification request completed.");
    // Get the Firebase login token.
    const token = await credential.user.getIdToken();

    // Ask Netlify to assign the Supabase authenticated role.
    const response = await fetch("/.netlify/functions/set-user-role", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`
      }
    });

    const result = await response.json();

    if (!response.ok || !result.success) {
      throw new Error(result.error || "Could not update user role.");
    }

    // Refresh Firebase token to include the new role.
    await credential.user.getIdToken(true);

    $("register-form").reset();
    showToast("Account created. Welcome!");

  } catch (error) {
    console.error(error);
    showToast("Account setup needs attention. Please contact the administrator.");
  }
});


$("login-form").addEventListener("submit", async event => {
  event.preventDefault();

  const email = $("login-email").value.trim().toLowerCase();
  const password = $("login-password").value;

  try {
    await signInWithEmailAndPassword(auth, email, password);

    // Get the Firebase login token.
    const token = await auth.currentUser.getIdToken();

    // Ask Netlify to assign the Supabase authenticated role.
    const response = await fetch("/.netlify/functions/set-user-role", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`
      }
    });

    const result = await response.json();

    if (!response.ok || !result.success) {
      throw new Error(result.error || "Could not update user role.");
    }

    // Refresh the token so it contains the new role.
    await auth.currentUser.getIdToken(true);

    $("login-form").reset();
    showToast("You are now logged in.");

  } catch (error) {
    console.error(error);
    showToast(
      "Login succeeded, but account setup needs attention. Please try again later."
    );
  }
});

function firebaseMessage(error) {
  const messages = {
    "auth/email-already-in-use": "An account with this email already exists.",
    "auth/invalid-email": "Please enter a valid email address.",
    "auth/invalid-credential": "Email or password is incorrect.",
    "auth/weak-password": "Your password must contain at least 6 characters.",
    "auth/network-request-failed": "Network error. Check your internet connection.",
    "permission-denied": "Firebase denied this action. Please check the Firestore security rules."
  };
  return messages[error?.code] || error?.message || "Something went wrong. Please try again.";
}
async function logout() {
  stopReferenceAudio();
  stopListeners();

  if (stopAdminNotifications) {
    stopAdminNotifications();
    stopAdminNotifications = null;
  }

  if (stopStudentNotifications) {
    stopStudentNotifications();
    stopStudentNotifications = null;
  }

  adminNotifications = [];
  studentNotifications = [];

  try {
    await signOut(auth);
    setView("home");
    showToast("You have logged out.");
  } catch (error) {
    showToast(firebaseMessage(error));
  }
}
onAuthStateChanged(auth, async user => {
  stopListeners();
  currentUser = user;
  currentRole = null;
  if (!user) {
    refreshHeader();
    if (document.querySelector(".view.active")?.id !== "view-home") setView("home");
    return;
  }
  try {
    const adminSnap = await getDoc(doc(db, "admins", user.uid));
    currentRole = adminSnap.exists() ? "admin" : "student";
    if (currentRole === "student") {
      const profile = await getDoc(doc(db, "users", user.uid));
      if (!profile.exists()) {
        await setDoc(doc(db, "users", user.uid), {
          uid: user.uid, name: user.displayName || user.email.split("@")[0],
          email: user.email, role: "student", createdAt: serverTimestamp()
        });
      }
      listenForStudentTests();
      listenForStudentNotifications();
    } else {
      listenForAdminTests();
      listenForAdminNotifications();
    }
    refreshHeader();
    const active = document.querySelector(".view.active")?.id;
    if (currentRole === "admin") setView("admin");
    else if (!active || ["view-home","view-login","view-register"].includes(active)) setView("dashboard");
    else if (active === "view-admin") setView("dashboard");
  } catch (error) {
    currentRole = null;
    refreshHeader();
    showToast("Could not load your account permissions. Check Firestore rules.");
    console.error(error);
  }
});
function getTimestampMillis(value) {
  if (value?.toMillis) return value.toMillis();
  if (value?.toDate) return value.toDate().getTime();

  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 0 : date.getTime();
}

function sortTestsNewestFirst(tests) {
  return tests.sort((a, b) =>
    getTimestampMillis(b.createdAt || b.submittedAt) -
    getTimestampMillis(a.createdAt || a.submittedAt)
  );
}

function listenForStudentTests() {
  const q = query(
    collection(db, "tests"),
    where("uid", "==", currentUser.uid)
  );

  stopStudentTests = onSnapshot(q, snapshot => {
    studentTests = sortTestsNewestFirst(
      snapshot.docs.map(d => ({ id: d.id, ...d.data() }))
    );

    if (currentAttempt) {
      const updated = studentTests.find(t => t.id === currentAttempt.id);

      if (updated) {
        currentAttempt = updated;

        if ($("view-result").classList.contains("active")) {
          renderStudentScore(updated);
        }
      }
    }

    renderDashboard();

    if ($("view-history").classList.contains("active")) {
      renderHistory();
    }
  }, error => {
    console.error("Student tests error:", error);
    showToast("Could not load your test history. Check the browser console.");
  });
}
function listenForAdminTests() {
  const q = collection(db, "tests");

  stopAdminTests = onSnapshot(q, snapshot => {
    adminTests = sortTestsNewestFirst(
      snapshot.docs.map(d => ({ id: d.id, ...d.data() }))
    );

    renderAdmin();
  }, error => {
    console.error("Admin submissions error:", error);
    showToast("Could not load student submissions. Check Firestore permissions.");
  });
}

let adminNotifications = [];
let studentNotifications = [];
let stopStudentNotifications = null;

function listenForStudentNotifications() {
  if (stopStudentNotifications) {
    stopStudentNotifications();
  }

  const q = query(
    collection(db, "notifications"),
    where("uid", "==", currentUser.uid)
  );

  stopStudentNotifications = onSnapshot(q, snapshot => {
    studentNotifications = snapshot.docs
      .map(d => ({ id: d.id, ...d.data() }))
      .sort((a, b) => {
        const timeA = a.createdAt?.toMillis?.() || 0;
        const timeB = b.createdAt?.toMillis?.() || 0;
        return timeB - timeA;
      });

    renderStudentNotifications();
  }, error => {
    console.error("Student notifications error:", error);
    showToast("Could not load your notifications.");
  });
}

function renderStudentNotifications() {
  const container = $("student-notifications");
  if (!container) return;

  if (!studentNotifications.length) {
    container.innerHTML =
      '<div class="empty-state">You have no notifications yet.</div>';
    return;
  }

  container.innerHTML = studentNotifications.map(notification => `
    <div class="notification-item">
      <strong>Result update</strong>
      <p>${escapeHTML(notification.message || "Your result is ready.")}</p>
      <small>${notification.createdAt?.toDate
        ? notification.createdAt.toDate().toLocaleString()
        : "Just now"}</small>
    </div>
  `).join("");
}
let stopAdminNotifications = null;

function listenForAdminNotifications() {
  const q = collection(db, "notifications");

  stopAdminNotifications = onSnapshot(q, snapshot => {
    adminNotifications = snapshot.docs
      .map(d => ({
        id: d.id,
        ...d.data()
      }))
      .sort((a, b) => {
        const timeA = a.createdAt?.toMillis?.() || 0;
        const timeB = b.createdAt?.toMillis?.() || 0;
        return timeB - timeA;
      });

    renderAdminNotifications();
  }, error => {
    console.error("Admin notifications error:", error);
    showToast("Could not load admin notifications.");
  });
}

function renderAdminNotifications() {
  const container = $("admin-notifications");
  if (!container) return;

  if (!adminNotifications.length) {
    container.innerHTML = "<p>No notifications yet.</p>";
    return;
  }

  container.innerHTML = adminNotifications.map(notification => `
    <div class="notification-item">
      <strong>${escapeHTML(notification.studentName || "Student")}</strong>
      <p>${escapeHTML(notification.message || "Submitted a test.")}</p>
      <small>${notification.createdAt?.toDate
        ? notification.createdAt.toDate().toLocaleString()
        : "Just now"}</small>
    </div>
  `).join("");
}

function getUserTests() { return studentTests; }

function renderDashboard() {
  if (!currentUser || currentRole !== "student") return;
  const tests = getUserTests();
  $("student-name").textContent = studentName().split(" ")[0];
  $("student-avatar").textContent = studentName().trim().charAt(0).toUpperCase();
  $("stat-tests").textContent = tests.length;
  $("stat-last").textContent = tests.length ? displayDate(tests[0].createdAt) : "—";
  renderTestList($("dashboard-recent"), tests.slice(0, 3));
}
function displayDate(value) {
  if (!value) return "—";
  const date = value?.toDate ? value.toDate() : new Date(value);
  return date.toLocaleString();
}
function seconds(value) { return Math.max(0, Number(value || 0)); }
function renderTestList(container, tests) {
  if (!tests.length) {
    container.innerHTML = `<div class="empty-state">No test attempts yet. Start your first assessment when you're ready.</div>`;
    return;
  }
  container.innerHTML = tests.map(test => `
    <article class="history-item">
      <div><strong>${escapeHtml(test.section)}</strong><small>${escapeHtml(displayDate(test.createdAt))} · ${Math.floor(seconds(test.duration)/60)}m ${seconds(test.duration)%60}s recording</small>
      <div class="history-audio-actions"><button class="text-button" data-recording-action="play" data-attempt-id="${escapeHtml(test.id)}">Play recording</button><button class="text-button" data-recording-action="download" data-attempt-id="${escapeHtml(test.id)}">Download</button></div>
      <audio class="history-audio" controls hidden></audio></div>
      <span class="history-status">${typeof test.percentage === "number" ? `${test.score}/100 (${test.percentage}%) · ${escapeHtml(test.grade || "Graded")}` : escapeHtml(test.status || "Submitted · awaiting review")}</span>
    </article>`).join("");
}
function renderHistory() { renderTestList($("full-history"), getUserTests()); }

function openAudioDatabase() {
  return new Promise((resolve, reject) => {
    if (!window.indexedDB) return reject(new Error("IndexedDB unavailable"));
    const request = indexedDB.open(AUDIO_DB_NAME, 1);
    request.onupgradeneeded = () => { if (!request.result.objectStoreNames.contains(AUDIO_DB_STORE)) request.result.createObjectStore(AUDIO_DB_STORE); };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
async function saveAttemptRecording(id, blob) {
  const database = await openAudioDatabase();
  return new Promise((resolve, reject) => {
    const tx = database.transaction(AUDIO_DB_STORE, "readwrite");
    tx.objectStore(AUDIO_DB_STORE).put(blob, id);
    tx.oncomplete = () => { database.close(); resolve(); };
    tx.onerror = () => { database.close(); reject(tx.error); };
  });
}
async function getAttemptRecording(id) {
  const database = await openAudioDatabase();
  return new Promise((resolve, reject) => {
    const tx = database.transaction(AUDIO_DB_STORE, "readonly");
    const request = tx.objectStore(AUDIO_DB_STORE).get(id);
    request.onsuccess = () => { database.close(); resolve(request.result || null); };
    request.onerror = () => { database.close(); reject(request.error); };
  });
}

// Upload each student's recording to the private Supabase Storage bucket.
async function uploadAttemptRecording(id, blob) {
  if (!currentUser) throw new Error("Student is not logged in.");
  if (!blob || !blob.size) throw new Error("The recording is empty.");
  const isMp4 = /mp4|m4a/i.test(blob.type || "");
  const extension = isMp4 ? "mp4" : "webm";
  const filePath = `${currentUser.uid}/${id}.${extension}`;
  const { data, error } = await supabase.storage
    .from("student-recordings")
    .upload(filePath, blob, {
      contentType: blob.type || (isMp4 ? "audio/mp4" : "audio/webm"),
      upsert: false
    });
  if (error) {
    console.error("Supabase recording upload failed:", error);
    throw error;
  }
  return data.path || filePath;
}

// Prefer the cloud copy so recordings can be opened on another device.
// Fall back to this browser's IndexedDB for older submissions.
async function getRecordingForAttempt(attempt) {
  if (attempt?.recordingPath) {
    const { data, error } = await supabase.storage
      .from("student-recordings")
      .download(attempt.recordingPath);
    if (!error && data) return data;
    console.error("Cloud recording download failed:", error);
  }
  return attempt?.id ? getAttemptRecording(attempt.id) : null;
}

$("start-test").addEventListener("click", async () => {
  if (currentRole !== "student") return;
  selectedSection = sections[Math.floor(Math.random() * sections.length)];
  stopReferenceAudio(); resetRecorder();
  $("test-range").textContent = selectedSection.label;
  $("recording-note").textContent = "Record and stop your attempt before submitting.";
  $("opening-verse").textContent = "Loading verified Qur'an text…";
  $("opening-verse-number").textContent = `Surah 67 · Verse ${selectedSection.start}`;
  $("play-opening").disabled = true;
  $("test-source-status").textContent = "Loading verse text and reference recitation…";
  setView("test");
  await loadSelectedVerses();
});

async function loadSelectedVerses() {
  try {
    const response = await fetch(`${QURAN_API}/verses/by_chapter/67?fields=text_uthmani&per_page=50`);
    if (!response.ok) throw new Error(`Qur'an API ${response.status}`);
    const data = await response.json();
    sectionVerses = (data.verses || []).filter(v => {
      const n = Number(String(v.verse_key || "").split(":")[1]);
      return n >= selectedSection.start && n <= selectedSection.end;
    });
    if (sectionVerses.length !== 10 || sectionVerses.some(v => !v.text_uthmani)) throw new Error("Incomplete verses");
    $("opening-verse").textContent = sectionVerses[0].text_uthmani;
    $("play-opening").disabled = false;
    $("test-source-status").textContent = "Text loaded. Reference audio is provided by Mishary Alafasy.";
  } catch (error) {
    sectionVerses = [];
    $("opening-verse").textContent = "Could not load the verse text. Check your internet connection and try again.";
    $("test-source-status").textContent = "Qur'an text could not be loaded. No test has started.";
    showToast("Unable to load Qur'an text. Please try again.");
  }
}
function audioUrl(verse) { return `${AUDIO_BASE}067${String(verse).padStart(3, "0")}.mp3`; }
function playOpeningVerse() {
  if (!selectedSection) return;
  $("reference-audio").src = audioUrl(selectedSection.start);
  $("reference-audio").play().catch(() => showToast("Reference audio could not play."));
}
$("play-opening").addEventListener("click", playOpeningVerse);

$("record-button").addEventListener("click", startRecording);
$("stop-button").addEventListener("click", stopRecording);
async function startRecording() {
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) return showToast("Use an updated Chrome browser on HTTPS or localhost to record.");
  try {
    activeStream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    recordedChunks = [];
    const mimeType = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"].find(t => MediaRecorder.isTypeSupported(t));
    mediaRecorder = new MediaRecorder(activeStream, mimeType ? { mimeType } : undefined);
    mediaRecorder.addEventListener("dataavailable", e => { if (e.data.size) recordedChunks.push(e.data); });
    mediaRecorder.addEventListener("stop", () => {
      recordingBlob = new Blob(recordedChunks, { type: mediaRecorder.mimeType || "audio/webm" });
      if (recordingUrl) URL.revokeObjectURL(recordingUrl);
      recordingUrl = URL.createObjectURL(recordingBlob);
      $("recording-playback").src = recordingUrl;
      $("recording-playback").hidden = false;
      $("submit-test").disabled = false;
      $("recording-note").textContent = "Recording ready. Listen before submitting.";
      $("record-status").textContent = "Recording ready on this device";
      $("record-icon").textContent = "✓";
      activeStream?.getTracks().forEach(t => t.stop()); activeStream = null;
    });
    mediaRecorder.start();
    recordingStartedAt = Date.now(); elapsedSeconds = 0;
    $("record-button").disabled = true; $("stop-button").disabled = false;
    $("record-status").textContent = "Recording…"; $("record-icon").textContent = "🔴";
    timerInterval = setInterval(updateTimer, 1000); updateTimer();
  } catch (error) {
    showToast(error.name === "NotAllowedError" ? "Microphone permission was denied. Allow microphone access and try again." : "Could not start microphone recording.");
  }
}
function updateTimer() {
  elapsedSeconds = Math.floor((Date.now() - recordingStartedAt) / 1000);
  $("record-timer").textContent = `${String(Math.floor(elapsedSeconds/60)).padStart(2,"0")}:${String(elapsedSeconds%60).padStart(2,"0")}`;
}
function stopRecording() {
  if (mediaRecorder?.state === "recording") {
    mediaRecorder.stop(); clearInterval(timerInterval);
    $("record-button").disabled = false; $("stop-button").disabled = true;
  }
}
function resetRecorder() {
  if (mediaRecorder?.state === "recording") mediaRecorder.stop();
  activeStream?.getTracks().forEach(t => t.stop()); activeStream = null;
  clearInterval(timerInterval);
  if (recordingUrl) URL.revokeObjectURL(recordingUrl);
  mediaRecorder = null; recordedChunks = []; recordingBlob = null; recordingUrl = null; elapsedSeconds = 0;
  $("record-timer").textContent = "00:00"; $("record-status").textContent = "Not recording"; $("record-icon").textContent = "🎙";
  $("record-button").disabled = false; $("stop-button").disabled = true; $("submit-test").disabled = true;
  $("recording-playback").hidden = true; $("recording-playback").removeAttribute("src");
}

$("submit-test").addEventListener("click", async () => {
  if (!recordingBlob || !selectedSection || currentRole !== "student" || sectionVerses.length !== 10) return;
  $("submit-test").disabled = true;
  const id = crypto.randomUUID?.() || `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const attempt = {
    uid: currentUser.uid, email: currentUser.email, studentName: studentName(),
    section: selectedSection.label, startVerse: selectedSection.start, endVerse: selectedSection.end,
    duration: elapsedSeconds, createdAt: Date.now(), status: "Submitted · awaiting admin review",
    score: null, maxScore: 100, percentage: null, grade: null, ratings: []
  };
  try {
    // Keep a local backup, then upload the recording before creating the test record.
    await saveAttemptRecording(id, recordingBlob);
    const recordingPath = await uploadAttemptRecording(id, recordingBlob);
    await setDoc(doc(db, "tests", id), {
      ...attempt,
      recordingPath,
      recordingContentType: recordingBlob.type || "audio/webm",
      createdAt: serverTimestamp(),
      submittedAt: serverTimestamp()
    });

  try {
  await setDoc(doc(db, "notifications", `${id}_submitted`), {
    type: "test_submitted",
    uid: currentUser.uid,
    studentName: currentUser.displayName || currentUser.email,
    email: currentUser.email,
    testId: id,
    message: `${currentUser.displayName || currentUser.email} submitted a Surah Al-Mulk recitation test.`,
    read: false,
    createdAt: serverTimestamp()
  });
  } catch (notificationError) {
  console.error("Admin notification could not be saved:", notificationError);
  }

  await sendPushNotification("test_submitted", id);
    currentAttempt = { id, ...attempt };
    $("result-range").textContent = selectedSection.label;
    $("result-date").textContent = new Date().toLocaleString();
    $("result-duration").textContent = `${Math.floor(elapsedSeconds/60)}m ${elapsedSeconds%60}s`;
    renderStudentScore(currentAttempt);
    renderReviewVerses();
    setView("result");
    showToast("Your submission has been saved.");
  } catch (error) {
    $("submit-test").disabled = false;
    console.error(error);
    showToast("Could not submit your test. Check your internet connection and Firestore rules.");
  }
});

function renderStudentScore(attempt) {
  const graded = typeof attempt?.percentage === "number";
  $("student-score-text").textContent = graded ? `Your score: ${attempt.score} / 100 (${attempt.percentage}%)` : "Your score: Awaiting admin review";
  $("student-grade-badge").textContent = graded ? (attempt.grade || "Graded") : "Pending review";
  $("student-score-note").textContent = graded
    ? "Your administrator has saved your manual verse-by-verse assessment."
    : "Your score will appear here as soon as the administrator saves your verse-by-verse marks.";
}
function renderReviewVerses() {
  $("review-verses").innerHTML = sectionVerses.map((v, i) => `<div class="review-verse"><span>${selectedSection.start+i}</span><p lang="ar" dir="rtl">${escapeHtml(v.text_uthmani)}</p></div>`).join("");
  referenceAudioQueue = Array.from({ length: 10 }, (_, i) => selectedSection.start + i);
  referenceAudioIndex = 0;
  $("reference-track-label").textContent = `Ready · Verses ${selectedSection.start}–${selectedSection.end}`;
}
function stopReferenceAudio() {
  const audio = $("reference-audio");
  if (audio) { audio.pause(); audio.removeAttribute("src"); audio.load(); }
  referenceAudioQueue = []; referenceAudioIndex = 0;
}
function playReferenceTrack(index = 0) {
  if (!referenceAudioQueue.length) return;
  referenceAudioIndex = Math.max(0, Math.min(index, referenceAudioQueue.length - 1));
  const verse = referenceAudioQueue[referenceAudioIndex];
  $("reference-audio").src = audioUrl(verse);
  $("reference-track-label").textContent = `Playing verse ${verse} of 30 · ${referenceAudioIndex+1}/10`;
  $("reference-audio").play().catch(() => showToast("Reference audio could not play."));
}
$("play-full-section").addEventListener("click", () => playReferenceTrack(0));
$("stop-full-section").addEventListener("click", () => {
  $("reference-audio").pause(); $("reference-track-label").textContent = "Playback paused";
});
$("reference-audio").addEventListener("ended", () => {
  if (referenceAudioIndex < referenceAudioQueue.length-1) playReferenceTrack(referenceAudioIndex+1);
  else $("reference-track-label").textContent = "Complete section finished";
});
$("download-recording").addEventListener("click", () => {
  if (!recordingBlob) return showToast("This recording is no longer available in this page session.");
  downloadBlob(recordingBlob, `surah-al-mulk-${selectedSection?.start || 0}-${selectedSection?.end || 0}.webm`);
});
function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a"); a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
document.addEventListener("click", async event => {
  const action = event.target.closest("[data-recording-action]");
  if (!action) return;

  try {
    const attempt = studentTests.find(test => test.id === action.dataset.attemptId);
    const blob = await getRecordingForAttempt(attempt || { id: action.dataset.attemptId });
    if (!blob) return showToast("The recording could not be found in cloud storage or on this device.");
    if (action.dataset.recordingAction === "download") downloadBlob(blob, `surah-al-mulk-attempt-${action.dataset.attemptId}.webm`);
    else {
      const row = action.closest(".history-item");
      const player = row.querySelector(".history-audio");
      if (player.dataset.objectUrl) URL.revokeObjectURL(player.dataset.objectUrl);
      player.dataset.objectUrl = URL.createObjectURL(blob);
      player.src = player.dataset.objectUrl; player.hidden = false; player.play();
    }
  } catch { showToast("Could not open the saved recording."); }
});

function renderAdmin() {
  if (currentRole !== "admin") return;
  const container = $("admin-submissions");
  if (!adminTests.length) {
    container.innerHTML = `<div class="empty-state">No student submissions yet.</div>`;
    return;
  }
  container.innerHTML = adminTests.map(test => `
    <article class="history-item">
      <div><strong>${escapeHtml(test.section || "Surah Al-Mulk")}</strong>
      <small>${escapeHtml(test.studentName || test.email || "Student")} · ${escapeHtml(test.email || "")}</small>
      <small>${escapeHtml(displayDate(test.createdAt))} · ${Math.floor(seconds(test.duration)/60)}m ${seconds(test.duration)%60}s</small></div>
      <div><span class="history-status">${typeof test.percentage === "number" ? `${test.score}/100 · ${escapeHtml(test.grade || "Graded")}` : "Awaiting review"}</span>
      <button class="text-button" type="button" data-admin-review="${escapeHtml(test.id)}">Review / grade</button></div>
    </article>`).join("");
}
$("admin-submissions").addEventListener("click", event => {
  const button = event.target.closest("[data-admin-review]");
  if (button) openAdminAttempt(button.dataset.adminReview);
});
async function openAdminAttempt(id) {
  if (currentRole !== "admin") return;
  const attempt = adminTests.find(t => t.id === id);
  if (!attempt) return showToast("That submission could not be found.");
  adminReviewAttempt = attempt;
  $("admin-review-title").textContent = `${attempt.section} · ${attempt.email}`;
  $("admin-review-meta").textContent = `${displayDate(attempt.createdAt)} · Listen to the student's recording, then mark each verse from 0 to 10.`;
  const saved = Array.isArray(attempt.ratings) && attempt.ratings.length === 10 ? attempt.ratings : Array(10).fill("");
  $("admin-verse-grades").innerHTML = Array.from({length:10}, (_, i) => `
    <div class="admin-grade-row"><label for="admin-verse-${i}">Verse ${Number(attempt.startVerse || 1)+i}</label>
    <input id="admin-verse-${i}" class="admin-verse-score" type="number" min="0" max="10" step="1" inputmode="numeric" value="${saved[i] === "" ? "" : Number(saved[i])}"></div>`).join("");
  $("admin-save-grade").disabled = false;
  updateAdminLiveScore();
  document.querySelectorAll(".admin-verse-score").forEach(input => input.addEventListener("input", updateAdminLiveScore));
  const player = $("admin-recording-player");
  if (adminRecordingUrl) URL.revokeObjectURL(adminRecordingUrl);
  player.hidden = true; player.removeAttribute("src");
  try {
    const blob = await getRecordingForAttempt(attempt);
    if (blob) { adminRecordingUrl = URL.createObjectURL(blob); player.src = adminRecordingUrl; player.hidden = false; }
    else showToast("The recording could not be found in cloud storage or on this device. The grading form is still available.");
  } catch (error) {
    console.error("Could not load student recording:", error);
    showToast("Could not load the recording. Check Supabase Storage access policies.");
  }
}
function updateAdminLiveScore() {
  const inputs = [...document.querySelectorAll(".admin-verse-score")];
  if (inputs.length !== 10) return;
  let total = 0, complete = true;
  inputs.forEach(input => {
    if (input.value.trim() === "") { complete = false; return; }
    const n = Number(input.value);
    if (!Number.isInteger(n) || n < 0 || n > 10) { complete = false; return; }
    total += n;
  });
  $("admin-live-score").textContent = `Score: ${total} / 100${complete ? ` (${total}%)` : " · complete all 10 marks"}`;
}
$("admin-save-grade").addEventListener("click", async () => {
  if (currentRole !== "admin" || !adminReviewAttempt) return;
  const inputs = [...document.querySelectorAll(".admin-verse-score")];
  if (inputs.length !== 10 || inputs.some(i => i.value.trim() === "" || !Number.isInteger(Number(i.value)) || Number(i.value) < 0 || Number(i.value) > 10))
    return showToast("Enter a whole-number score from 0 to 10 for all ten verses.");
  const ratings = inputs.map(i => Number(i.value));
  const score = ratings.reduce((sum, n) => sum+n, 0);
  const grade = score >= 90 ? "A · Mastered" : score >= 75 ? "B · Strong" : score >= 60 ? "C · Needs Revision" : "D · Re-practice Section";
  $("admin-save-grade").disabled = true;
  try {
    await updateDoc(doc(db, "tests", adminReviewAttempt.id), {
      ratings, score, maxScore: 100, percentage: score, grade,
      status: "Graded · visible to student", gradedAt: serverTimestamp()
    });
    try {
  await setDoc(doc(db, "notifications", `${adminReviewAttempt.id}_result_ready`), {
    type: "result_ready",
    uid: adminReviewAttempt.uid,
    studentName: adminReviewAttempt.studentName || "Student",
    email: adminReviewAttempt.email,
    testId: adminReviewAttempt.id,
    message: `Your Surah Al-Mulk test has been graded. Your score is ${score}/100 (${score}%). Grade: ${grade}.`,
    read: false,
    createdAt: serverTimestamp()
  });
} catch (notificationError) {
  console.error("Student result notification could not be saved:", notificationError);
}
await sendPushNotification(
  "result_ready",
  adminReviewAttempt.id,
  adminReviewAttempt.uid
);
    $("admin-review-meta").textContent = "Grades saved and synced. The student can now see the result.";
    showToast("Grades saved. The student's result has updated.");
  } catch (error) {
    console.error(error);
    showToast("Could not save grades. Check administrator permissions and Firestore rules.");
  } finally { $("admin-save-grade").disabled = false; }
});

refreshHeader();
document.querySelectorAll(".enable-push-button").forEach(button => {
  button.addEventListener("click", enablePushNotifications);
});
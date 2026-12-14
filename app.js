import { initializeApp } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js";
import {
  getDatabase,
  ref,
  set,
  get,
  onValue,
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-database.js";
import {
  getAuth,
  signInAnonymously,
  signInWithEmailAndPassword,
  signOut,
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";
import { firebaseConfig } from "./firebase-config.js";

const ADMIN_UID = "oVXjtY8EYmNEJXWAJJvhzx3492B3";

const DEFAULTS = {
  sourceUrl: "",
  zoom: 1,
  x: 0,
  y: 0,
  rotation: 0,
  mirrorH: false,
  mirrorV: false,
  cropTop: 0,
  cropRight: 0,
  cropBottom: 0,
  cropLeft: 0,
  brightness: 100,
  contrast: 100,
  saturation: 100,
  soften: 0,
};

const page = document.body.dataset.page;
const params = new URLSearchParams(location.search);
const isConfigured =
  firebaseConfig.apiKey !== "PASTE_API_KEY" &&
  firebaseConfig.databaseURL.startsWith("https://") &&
  !firebaseConfig.projectId.includes("YOUR_PROJECT");

let room = params.get("room") || localStorage.getItem("scs-room");
if (page === "control" && !room) {
  room = "scs-" + randomToken(24);
  localStorage.setItem("scs-room", room);
}
if (page === "control" && room) localStorage.setItem("scs-room", room);

const $ = (id) => document.getElementById(id);
let state = { ...DEFAULTS };
let db = null;
let auth = null;
let writeTimer = null;
let isApplyingRemote = false;
let dragState = null;

function randomToken(length) {
  const chars = "abcdefghjkmnpqrstuvwxyz23456789";
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => chars[b % chars.length]).join("");
}

function cleanViewUrl(url) {
  if (!url) return "";

  try {
    const u = new URL(url.trim());

    if (u.hostname !== "vdo.ninja" && !u.hostname.endsWith(".vdo.ninja"))
      return url;

    u.searchParams.set("noaudio", "");

    return u.toString();
  } catch {
    return url;
  }
}

function getOutputUrl() {
  const base = $("outputBase")?.value.trim() || "";
  if (!base || base.includes("your-site.example")) return "";
  try {
    const u = new URL(base);
    u.searchParams.set("room", room);
    return u.toString();
  } catch {
    return "";
  }
}

function setStatus(kind, text) {
  const el = $("connectionStatus");
  if (!el) return;
  el.className = `status-pill status-${kind}`;
  el.innerHTML = `<i></i> ${text}`;
}

function showMessage(text, visible = true) {
  const el = page === "output" ? $("outputMessage") : $("previewMessage");
  if (!el) return;
  if (page === "output") $("outputMessageText").textContent = text;
  el.style.display = visible ? "flex" : "none";
}

function render() {
  const frame = $("cameraFrame");
  if (frame) {
    const src = cleanViewUrl(state.sourceUrl);
    if (src && frame.dataset.src !== src) {
      frame.src = src;
      frame.dataset.src = src;
    }
    if (src) showMessage("", false);
    else
      showMessage(
        page === "output"
          ? "Waiting for the control desk to set a VDO.Ninja source."
          : "Paste your VDO.Ninja VIEW URL in Source Setup.",
      );
    const mirrorX = state.mirrorH ? -1 : 1;
    const mirrorY = state.mirrorV ? -1 : 1;
    frame.style.transform =
      `translate(${(state.x / 1920) * 100}%, ${(state.y / 1080) * 100}%) ` +
      `rotate(${state.rotation}deg) scale(${state.zoom}) scaleX(${mirrorX}) scaleY(${mirrorY})`;
    frame.style.clipPath = `inset(${state.cropTop}% ${state.cropRight}% ${state.cropBottom}% ${state.cropLeft}%)`;
    frame.style.filter = `brightness(${state.brightness / 100}) contrast(${state.contrast / 100}) saturate(${state.saturation / 100}) blur(${Number(state.soften || 0)}px)`;
  }
  if (page !== "control") return;

  const values = {
    zoom: `${Number(state.zoom).toFixed(2)}×`,
    posX: `${Math.round(state.x)} px`,
    posY: `${Math.round(state.y)} px`,
    rotation: `${Number(state.rotation).toFixed(1)}°`,
    cropTop: `${state.cropTop}%`,
    cropRight: `${state.cropRight}%`,
    cropBottom: `${state.cropBottom}%`,
    cropLeft: `${state.cropLeft}%`,
    brightness: `${state.brightness}%`,
    contrast: `${state.contrast}%`,
    saturation: `${state.saturation}%`,
    soften: `${Number(state.soften || 0).toFixed(2)} px`,
  };
  for (const [id, value] of Object.entries(values)) {
    const out = $(`${id}Value`);
    if (out) out.textContent = value;
    const input = $(id);
    if (input && document.activeElement !== input)
      input.value = state[id === "posX" ? "x" : id === "posY" ? "y" : id];
  }
  $("flipH").setAttribute("aria-pressed", String(!!state.mirrorH));
  $("flipV").setAttribute("aria-pressed", String(!!state.mirrorV));
  $("positionReadout").textContent =
    `X ${Math.round(state.x)} / Y ${Math.round(state.y)}`;
  $("sourceState").textContent = state.sourceUrl
    ? "SOURCE CONNECTED"
    : "SOURCE NOT SET";
  if ($("sourceUrl") && document.activeElement !== $("sourceUrl"))
    $("sourceUrl").value = state.sourceUrl;
  updateOutputLink();
}

function updateOutputLink() {
  if (!$("outputUrlPreview")) return;
  $("outputUrlPreview").textContent =
    getOutputUrl() || "Set your public output URL after hosting.";
}

function queueWrite() {
  if (page !== "control" || !db || !auth?.currentUser || isApplyingRemote)
    return;
  clearTimeout(writeTimer);
  writeTimer = setTimeout(async () => {
    try {
      await set(ref(db, `rooms/${room}/state`), state);
      $("saveStatus").textContent = "● SYNCED TO LIVE OUTPUT";
    } catch (err) {
      $("saveStatus").textContent = `SYNC ERROR: ${err.message}`;
    }
  }, 120);
}

function update(patch) {
  state = { ...state, ...patch };
  render();
  queueWrite();
}

function bindRange(id, key, convert = Number) {
  const el = $(id);
  el.addEventListener("input", () => update({ [key]: convert(el.value) }));
}

function bindControls() {
  bindRange("zoom", "zoom");
  bindRange("posX", "x");
  bindRange("posY", "y");
  bindRange("rotation", "rotation");
  [
    "cropTop",
    "cropRight",
    "cropBottom",
    "cropLeft",
    "brightness",
    "contrast",
    "saturation",
    "soften",
  ].forEach((id) => bindRange(id, id));
  $("flipH").addEventListener("click", () =>
    update({ mirrorH: !state.mirrorH }),
  );
  $("flipV").addEventListener("click", () =>
    update({ mirrorV: !state.mirrorV }),
  );
  $("centerImage").addEventListener("click", () => update({ x: 0, y: 0 }));
  $("resetAll").addEventListener("click", () => {
    state = { ...DEFAULTS, sourceUrl: state.sourceUrl };
    render();
    queueWrite();
  });
  $("applySource").addEventListener("click", () => {
    const value = $("sourceUrl").value.trim();
    if (!value) return;
    if (!/^https:\/\/(www\.)?vdo\.ninja\//i.test(value)) {
      $("saveStatus").textContent =
        "Please paste a valid HTTPS VDO.Ninja VIEW URL.";
      return;
    }
    update({ sourceUrl: value });
    $("saveStatus").textContent = "SOURCE APPLIED";
  });
  $("sourceUrl").addEventListener("keydown", (e) => {
    if (e.key === "Enter") $("applySource").click();
  });
  $("outputBase").value = localStorage.getItem("scs-output-base") || "";
  $("outputBase").addEventListener("input", () => {
    localStorage.setItem("scs-output-base", $("outputBase").value.trim());
    updateOutputLink();
  });
  $("roomCode").value = room || "MISSING ROOM";
  $("copyRoom").addEventListener("click", () => copyText(room, $("copyRoom")));
  $("copyOutput").addEventListener("click", copyOutputLink);
  $("copyOutputTop").addEventListener("click", copyOutputLink);
  $("fullscreenPreview").addEventListener("click", () => {
    const stage = $("previewStage");
    if (stage.requestFullscreen) stage.requestFullscreen();
  });
  $("savePreset").addEventListener("click", () => {
    localStorage.setItem("scs-preset", JSON.stringify(state));
    $("saveStatus").textContent = "PRESET SAVED IN THIS BROWSER";
  });
  $("loadPreset").addEventListener("click", () => {
    const preset = localStorage.getItem("scs-preset");
    if (!preset) {
      $("saveStatus").textContent = "NO SAVED PRESET FOUND";
      return;
    }
    try {
      const parsed = JSON.parse(preset);
      state = { ...DEFAULTS, ...parsed };
      render();
      queueWrite();
      $("saveStatus").textContent = "PRESET LOADED";
    } catch {
      $("saveStatus").textContent = "PRESET COULD NOT BE LOADED";
    }
  });
  bindDrag();
}

function bindDrag() {
  const stage = $("previewStage");
  stage.addEventListener("pointerdown", (e) => {
    if (e.target.closest("button")) return;
    dragState = {
      x: e.clientX,
      y: e.clientY,
      startX: state.x,
      startY: state.y,
      rect: stage.getBoundingClientRect(),
    };
    stage.setPointerCapture(e.pointerId);
  });
  stage.addEventListener("pointermove", (e) => {
    if (!dragState) return;
    const dx = ((e.clientX - dragState.x) / dragState.rect.width) * 1920;
    const dy = ((e.clientY - dragState.y) / dragState.rect.height) * 1080;
    update({
      x: Math.max(-960, Math.min(960, Math.round(dragState.startX + dx))),
      y: Math.max(-540, Math.min(540, Math.round(dragState.startY + dy))),
    });
  });
  const end = () => {
    dragState = null;
  };
  stage.addEventListener("pointerup", end);
  stage.addEventListener("pointercancel", end);
  stage.addEventListener("lostpointercapture", end);
}

async function copyText(value, button) {
  if (!value) return;
  try {
    await navigator.clipboard.writeText(value);
    const old = button.textContent;
    button.textContent = "COPIED";
    setTimeout(() => (button.textContent = old), 1200);
  } catch {
    $("saveStatus").textContent =
      "Clipboard permission unavailable; copy the text manually.";
  }
}

function copyOutputLink() {
  const url = getOutputUrl();
  if (!url) {
    $("saveStatus").textContent = "Enter your hosted output.html URL first.";
    $("outputBase").focus();
    return;
  }
  copyText(url, $("copyOutput"));
}

async function connectFirebase() {
  if (!isConfigured) {
    if (page === "control") {
      setStatus("error", "FIREBASE NOT CONFIGURED");
      $("saveStatus").textContent =
        "Check firebase-config.js and save the real Firebase project settings.";
    } else {
      showMessage("Firebase is not configured. Check firebase-config.js.");
    }
    return;
  }

  try {
    const app = initializeApp(firebaseConfig);
    db = getDatabase(app);
    auth = getAuth(app);

    if (page === "control") {
      // The control desk must use the pre-created administrator account.
      // Never store the password in localStorage or in source code.
      if (auth.currentUser && auth.currentUser.uid !== ADMIN_UID) {
        await signOut(auth);
      }

      if (!auth.currentUser) {
        const savedEmail = localStorage.getItem("scs-admin-email") || "";
        const email = window.prompt(
          "Stream Cam Studio admin email:",
          savedEmail,
        );
        if (!email) throw new Error("Admin sign-in cancelled.");

        const password = window.prompt("Enter your Firebase admin password:");
        if (password === null || password.length === 0) {
          throw new Error("Admin password was not entered.");
        }

        const credential = await signInWithEmailAndPassword(
          auth,
          email.trim(),
          password,
        );
        if (credential.user.uid !== ADMIN_UID) {
          await signOut(auth);
          throw new Error(
            "This Firebase account is not the configured Stream Cam Studio administrator.",
          );
        }
        localStorage.setItem("scs-admin-email", email.trim());
      } else if (auth.currentUser.uid !== ADMIN_UID) {
        throw new Error(
          "The signed-in Firebase account is not the configured administrator.",
        );
      }

      setStatus("connected", "SYNC CONNECTED");
    } else {
      // Lightstream's output uses an anonymous Firebase session for read access.
      if (!auth.currentUser) await signInAnonymously(auth);
    }

    if (!room) {
      showMessage(
        "Missing room code. Open the output URL copied from the Control Desk.",
      );
      return;
    }

    onValue(
      ref(db, `rooms/${room}/state`),
      (snapshot) => {
        const remote = snapshot.val();
        if (remote && typeof remote === "object") {
          isApplyingRemote = true;
          state = { ...DEFAULTS, ...remote };
          render();
          isApplyingRemote = false;
        } else if (page === "control") {
          render();
          queueWrite();
        } else {
          showMessage(
            "Waiting for the control desk to publish camera settings.",
          );
        }
      },
      (error) => {
        if (page === "control") setStatus("error", "SYNC ERROR");
        showMessage(`Database error: ${error.message}`);
      },
    );
  } catch (err) {
    if (page === "control") setStatus("error", "CONNECTION FAILED");
    showMessage(`Firebase connection failed: ${err.message}`);
    const saveStatus = $("saveStatus");
    if (saveStatus) saveStatus.textContent = err.message;
  }
}

if (page === "control") {
  bindControls();
  render();
} else if (page === "output") {
  if (!room)
    showMessage("Missing room code. Add ?room=YOUR_ROOM to this output URL.");
}
connectFirebase();

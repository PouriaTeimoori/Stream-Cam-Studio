import { initializeApp } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js";

import {
  getDatabase,
  ref,
  set,
  onValue,
  get,
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-database.js";

import {
  getAuth,
  signInWithEmailAndPassword,
  signOut,
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";

import { firebaseConfig } from "./firebase-config.js";

// ==========================================
// ADMIN CONFIGURATION
// ==========================================

const ADMIN_UID = "oVXjtY8EYmNEJXWAJJvhzx3492B3";

// ==========================================
// DEFAULT CAMERA SETTINGS
// ==========================================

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

// ==========================================
// APPLICATION INITIALIZATION
// ==========================================

const page = document.body.dataset.page;

const params = new URLSearchParams(window.location.search);

const $ = (id) => document.getElementById(id);

const isConfigured = Boolean(
  firebaseConfig?.apiKey &&
  firebaseConfig.apiKey !== "PASTE_API_KEY" &&
  firebaseConfig?.databaseURL?.startsWith("https://") &&
  firebaseConfig?.projectId &&
  !firebaseConfig.projectId.includes("YOUR_PROJECT"),
);

let room = params.get("room") || localStorage.getItem("scs-room");

if (page === "control" && !room) {
  room = `scs-${randomToken(24)}`;
}

if (page === "control" && room) {
  localStorage.setItem("scs-room", room);
}

let state = { ...DEFAULTS };

let db = null;
let auth = null;

let writeTimer = null;
let writeVersion = 0;

let writeChain = Promise.resolve();

let isApplyingRemote = false;
let hasLocalEdits = false;

let dragState = null;
let activeRangeId = null;

// ==========================================
// RANDOM ROOM GENERATOR
// ==========================================

function randomToken(length) {
  const chars = "abcdefghjkmnpqrstuvwxyz23456789";

  const bytes = new Uint8Array(length);

  crypto.getRandomValues(bytes);

  return Array.from(bytes, (byte) => chars[byte % chars.length]).join("");
}

// ==========================================
// SOURCE URL
// ==========================================

function cleanViewUrl(value) {
  if (!value) return "";

  try {
    const url = new URL(value.trim());

    if (url.hostname !== "vdo.ninja" && !url.hostname.endsWith(".vdo.ninja")) {
      return value;
    }

    url.searchParams.set("noaudio", "");

    return url.toString();
  } catch {
    return value;
  }
}

// ==========================================
// OUTPUT URL
// ==========================================

function getOutputUrl() {
  const base = $("outputBase")?.value.trim() || "";

  if (!base || base.includes("your-site.example") || !room) {
    return "";
  }

  try {
    const url = new URL(base);

    url.searchParams.set("room", room);

    return url.toString();
  } catch {
    return "";
  }
}

// ==========================================
// STATUS
// ==========================================

function setStatus(kind, message) {
  const element = $("connectionStatus");

  if (!element) return;

  element.className = `status-pill status-${kind}`;

  element.innerHTML = `<i></i> ${message}`;
}

function showMessage(message, visible = true) {
  const element = page === "output" ? $("outputMessage") : $("previewMessage");

  if (!element) return;

  if (page === "output") {
    const text = $("outputMessageText");

    if (text) text.textContent = message;
  } else {
    element.textContent = message;
  }

  element.style.display = visible ? "flex" : "none";
}

// ==========================================
// CAMERA RENDER ENGINE
// ==========================================

function render() {
  const frame = $("cameraFrame");

  if (frame) {
    const source = cleanViewUrl(state.sourceUrl);

    if (source && frame.dataset.src !== source) {
      frame.src = source;

      frame.dataset.src = source;
    }

    if (source) {
      showMessage("", false);
    } else {
      showMessage(
        page === "output"
          ? "Waiting for camera settings..."
          : "Paste your VDO.Ninja VIEW URL.",
      );
    }

    const mirrorX = state.mirrorH ? -1 : 1;

    const mirrorY = state.mirrorV ? -1 : 1;

    frame.style.transform =
      `translate(
        ${(Number(state.x) / 1920) * 100}%,
        ${(Number(state.y) / 1080) * 100}%
      ) ` +
      `rotate(${Number(state.rotation)}deg) ` +
      `scale(${Number(state.zoom)})
       scaleX(${mirrorX})
       scaleY(${mirrorY})`;

    frame.style.clipPath = `inset(
        ${Number(state.cropTop)}%
        ${Number(state.cropRight)}%
        ${Number(state.cropBottom)}%
        ${Number(state.cropLeft)}%
      )`;

    frame.style.filter = `brightness(${Number(state.brightness) / 100})
       contrast(${Number(state.contrast) / 100})
       saturate(${Number(state.saturation) / 100})
       blur(${Number(state.soften || 0)}px)`;
  }

  if (page !== "control") return;

  const values = {
    zoom: `${Number(state.zoom).toFixed(2)}×`,

    posX: `${Math.round(Number(state.x))} px`,

    posY: `${Math.round(Number(state.y))} px`,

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
    const output = $(`${id}Value`);

    if (output) {
      output.textContent = value;
    }

    const input = $(id);

    if (input && input !== document.activeElement && activeRangeId !== id) {
      const key = id === "posX" ? "x" : id === "posY" ? "y" : id;

      input.value = state[key];
    }
  }

  $("flipH")?.setAttribute("aria-pressed", String(Boolean(state.mirrorH)));

  $("flipV")?.setAttribute("aria-pressed", String(Boolean(state.mirrorV)));

  const positionReadout = $("positionReadout");

  if (positionReadout) {
    positionReadout.textContent = `X ${Math.round(Number(state.x))} / Y ${Math.round(Number(state.y))}`;
  }

  const sourceState = $("sourceState");

  if (sourceState) {
    sourceState.textContent = state.sourceUrl
      ? "SOURCE CONNECTED"
      : "SOURCE NOT SET";
  }

  const sourceInput = $("sourceUrl");

  if (sourceInput && sourceInput !== document.activeElement) {
    sourceInput.value = state.sourceUrl || "";
  }

  updateOutputLink();
}

// ==========================================
// OUTPUT LINK
// ==========================================

function updateOutputLink() {
  const preview = $("outputUrlPreview");

  if (!preview) return;

  preview.textContent = getOutputUrl() || "Set your hosted output URL first.";
}

// ==========================================
// FIREBASE SAVE ENGINE
// ==========================================

function queueWrite() {
  if (page !== "control" || !db || !auth?.currentUser || isApplyingRemote) {
    return;
  }

  clearTimeout(writeTimer);

  const thisVersion = ++writeVersion;

  const saveStatus = $("saveStatus");

  if (saveStatus) {
    saveStatus.textContent = "● SAVING CAMERA SETTINGS...";
  }

  writeTimer = setTimeout(() => {
    const payload = { ...state };

    const stateRef = ref(db, `rooms/${room}/state`);

    writeChain = writeChain

      .catch(() => {})

      .then(async () => {
        if (!auth?.currentUser) {
          throw new Error("Administrator authentication expired.");
        }

        // Make sure Firebase has a valid authentication token.
        await auth.currentUser.getIdToken();

        // Save complete camera state.
        await set(stateRef, payload);
      })

      .then(() => {
        if (thisVersion === writeVersion && $("saveStatus")) {
          $("saveStatus").textContent = "● SYNCED TO LIVE OUTPUT";
        }
      })

      .catch((error) => {
        if (thisVersion === writeVersion && $("saveStatus")) {
          $("saveStatus").textContent = `SYNC ERROR: ${error.message}`;
        }

        console.error("Firebase write failed:", error);
      });
  }, 220);
}

// ==========================================
// UPDATE CAMERA STATE
// ==========================================

function update(patch) {
  if (page !== "control") return;

  hasLocalEdits = true;

  state = {
    ...state,

    ...patch,
  };

  render();

  queueWrite();
}

// ==========================================
// RANGE CONTROLS
// ==========================================

function bindRange(id, key, convert = Number) {
  const input = $(id);

  if (!input) return;

  input.addEventListener("pointerdown", () => {
    activeRangeId = id;
  });

  input.addEventListener("pointerup", () => {
    activeRangeId = null;

    queueWrite();
  });

  input.addEventListener("pointercancel", () => {
    activeRangeId = null;

    queueWrite();
  });

  input.addEventListener("blur", () => {
    if (activeRangeId === id) {
      activeRangeId = null;
    }
  });

  input.addEventListener("input", () => {
    update({
      [key]: convert(input.value),
    });
  });

  input.addEventListener("change", queueWrite);
}

// ==========================================
// CONTROL PANEL
// ==========================================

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

  $("flipH")?.addEventListener("click", () => {
    update({
      mirrorH: !state.mirrorH,
    });
  });

  $("flipV")?.addEventListener("click", () => {
    update({
      mirrorV: !state.mirrorV,
    });
  });

  $("centerImage")?.addEventListener("click", () => {
    update({
      x: 0,

      y: 0,
    });
  });

  $("resetAll")?.addEventListener("click", () => {
    const sourceUrl = state.sourceUrl;

    state = {
      ...DEFAULTS,

      sourceUrl,
    };

    hasLocalEdits = true;

    render();

    queueWrite();
  });

  $("applySource")?.addEventListener("click", () => {
    const value = $("sourceUrl")?.value.trim() || "";

    if (!value) return;

    if (!/^https:\/\/(www\.)?vdo\.ninja\//i.test(value)) {
      const status = $("saveStatus");

      if (status) {
        status.textContent = "Please paste a valid HTTPS VDO.Ninja VIEW URL.";
      }

      return;
    }

    update({
      sourceUrl: value,
    });

    const status = $("saveStatus");

    if (status) {
      status.textContent = "SOURCE APPLIED — SAVING...";
    }
  });

  $("sourceUrl")?.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      $("applySource")?.click();
    }
  });

  const outputBase = $("outputBase");

  if (outputBase) {
    outputBase.value = localStorage.getItem("scs-output-base") || "";

    outputBase.addEventListener("input", () => {
      localStorage.setItem("scs-output-base", outputBase.value.trim());

      updateOutputLink();
    });
  }

  const roomCode = $("roomCode");

  if (roomCode) {
    roomCode.value = room || "MISSING ROOM";
  }

  $("copyRoom")?.addEventListener("click", () => {
    copyText(room, $("copyRoom"));
  });

  $("copyOutput")?.addEventListener("click", copyOutputLink);

  $("copyOutputTop")?.addEventListener("click", copyOutputLink);

  $("fullscreenPreview")?.addEventListener("click", () => {
    const stage = $("previewStage");

    if (stage?.requestFullscreen) {
      stage.requestFullscreen();
    }
  });

  $("savePreset")?.addEventListener("click", () => {
    localStorage.setItem("scs-preset", JSON.stringify(state));

    const status = $("saveStatus");

    if (status) {
      status.textContent = "PRESET SAVED IN THIS BROWSER";
    }
  });

  $("loadPreset")?.addEventListener("click", () => {
    const preset = localStorage.getItem("scs-preset");

    if (!preset) {
      const status = $("saveStatus");

      if (status) {
        status.textContent = "NO SAVED PRESET FOUND";
      }

      return;
    }

    try {
      const parsed = JSON.parse(preset);

      hasLocalEdits = true;

      state = {
        ...DEFAULTS,

        ...parsed,
      };

      render();

      queueWrite();

      const status = $("saveStatus");

      if (status) {
        status.textContent = "PRESET LOADED — SAVING...";
      }
    } catch {
      const status = $("saveStatus");

      if (status) {
        status.textContent = "PRESET COULD NOT BE LOADED";
      }
    }
  });

  bindDrag();
}

// ==========================================
// DRAG CAMERA PREVIEW
// ==========================================

function bindDrag() {
  const stage = $("previewStage");

  if (!stage) return;

  stage.addEventListener("pointerdown", (event) => {
    if (event.target.closest("button, input, a")) {
      return;
    }

    dragState = {
      pointerId: event.pointerId,

      startClientX: event.clientX,

      startClientY: event.clientY,

      startX: Number(state.x),

      startY: Number(state.y),

      rect: stage.getBoundingClientRect(),
    };

    stage.setPointerCapture(event.pointerId);
  });

  stage.addEventListener("pointermove", (event) => {
    if (!dragState || event.pointerId !== dragState.pointerId) {
      return;
    }

    const dx =
      ((event.clientX - dragState.startClientX) / dragState.rect.width) * 1920;

    const dy =
      ((event.clientY - dragState.startClientY) / dragState.rect.height) * 1080;

    update({
      x: Math.max(-960, Math.min(960, Math.round(dragState.startX + dx))),

      y: Math.max(-540, Math.min(540, Math.round(dragState.startY + dy))),
    });
  });

  const endDrag = () => {
    if (!dragState) return;

    dragState = null;

    queueWrite();
  };

  stage.addEventListener("pointerup", endDrag);

  stage.addEventListener("pointercancel", endDrag);

  stage.addEventListener("lostpointercapture", endDrag);
}

// ==========================================
// CLIPBOARD
// ==========================================

async function copyText(value, button) {
  if (!value) return;

  try {
    await navigator.clipboard.writeText(value);

    if (!button) return;

    const oldText = button.textContent;

    button.textContent = "COPIED";

    setTimeout(() => {
      button.textContent = oldText;
    }, 1200);
  } catch {
    const status = $("saveStatus");

    if (status) {
      status.textContent = "Clipboard unavailable; copy manually.";
    }
  }
}

// ==========================================
// COPY OUTPUT URL
// ==========================================

function copyOutputLink() {
  const url = getOutputUrl();

  if (!url) {
    const status = $("saveStatus");

    if (status) {
      status.textContent = "Enter your hosted output URL first.";
    }

    $("outputBase")?.focus();

    return;
  }

  copyText(url, $("copyOutputTop") || $("copyOutput"));
}

// ==========================================
// FIREBASE CONNECTION
// ==========================================

async function connectFirebase() {
  if (!isConfigured) {
    if (page === "control") {
      setStatus("error", "FIREBASE NOT CONFIGURED");

      const status = $("saveStatus");

      if (status) {
        status.textContent = "Check firebase-config.js.";
      }
    } else {
      showMessage("Firebase is not configured. Check firebase-config.js.");
    }

    return;
  }

  try {
    // Initialize Firebase.
    const app = initializeApp(firebaseConfig);

    db = getDatabase(app);

    auth = getAuth(app);

    // Wait until Firebase restores the previous login session.
    await auth.authStateReady();

    // ======================================
    // ADMIN AUTHENTICATION
    // ======================================

    if (page === "control") {
      // Remove a session belonging to a different user.
      if (auth.currentUser && auth.currentUser.uid !== ADMIN_UID) {
        await signOut(auth);
      }

      if (!auth.currentUser) {
        const savedEmail = localStorage.getItem("scs-admin-email") || "";

        const email = window.prompt(
          "Stream Cam Studio admin email:",
          savedEmail,
        );

        if (!email) {
          throw new Error("Admin sign-in cancelled.");
        }

        const password = window.prompt("Enter your Firebase admin password:");

        if (!password) {
          throw new Error("Admin password was not entered.");
        }

        const credential = await signInWithEmailAndPassword(
          auth,
          email.trim(),
          password,
        );

        if (credential.user.uid !== ADMIN_UID) {
          await signOut(auth);

          throw new Error("This account is not the configured administrator.");
        }

        localStorage.setItem("scs-admin-email", email.trim());
      }

      if (auth.currentUser?.uid !== ADMIN_UID) {
        throw new Error("Administrator authentication failed.");
      }

      // Force a fresh Firebase ID token.
      await auth.currentUser.getIdToken(true);

      setStatus("connected", "SYNC CONNECTED");
    }

    // ======================================
    // OUTPUT DOES NOT NEED AUTHENTICATION
    // ======================================

    // Output uses public read permission.
    // No anonymous account is needed here.

    if (!room) {
      showMessage(
        "Missing room code. Open the output URL copied from the Control Desk.",
      );

      return;
    }

    const stateRef = ref(db, `rooms/${room}/state`);

    // ======================================
    // CONTROL DESK
    // ======================================

    if (page === "control") {
      const snapshot = await get(stateRef);

      const remoteState = snapshot.val();

      if (!hasLocalEdits && remoteState && typeof remoteState === "object") {
        isApplyingRemote = true;

        state = {
          ...DEFAULTS,

          ...remoteState,
        };

        isApplyingRemote = false;
      }

      render();

      // Publish initial state if room is new.
      if (hasLocalEdits || !remoteState) {
        queueWrite();
      }

      const status = $("saveStatus");

      if (status && !hasLocalEdits && remoteState) {
        status.textContent = "● SETTINGS LOADED — READY";
      }

      return;
    }

    // ======================================
    // LIVE OUTPUT LISTENER
    // ======================================

    if (page === "output") {
      onValue(
        stateRef,

        (snapshot) => {
          const remoteState = snapshot.val();

          if (remoteState && typeof remoteState === "object") {
            state = {
              ...DEFAULTS,

              ...remoteState,
            };

            render();
          } else {
            showMessage(
              "Waiting for the control desk to publish camera settings.",
            );
          }
        },

        (error) => {
          showMessage(`Database error: ${error.message}`);

          console.error("Output listener failed:", error);
        },
      );
    }
  } catch (error) {
    if (page === "control") {
      setStatus("error", "CONNECTION FAILED");
    }

    showMessage(`Firebase connection failed: ${error.message}`);

    const status = $("saveStatus");

    if (status) {
      status.textContent = `CONNECTION ERROR: ${error.message}`;
    }

    console.error("Firebase connection failed:", error);
  }
}

// ==========================================
// APPLICATION START
// ==========================================

if (page === "control") {
  bindControls();

  render();
} else if (page === "output") {
  if (!room) {
    showMessage(
      "Missing room code. Add the room code from the Control Desk output URL.",
    );
  }
}

connectFirebase();

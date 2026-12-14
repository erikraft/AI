import { initializeApp } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-app.js";
import { getAuth, GoogleAuthProvider, GithubAuthProvider, OAuthProvider, signInWithPopup, signInWithRedirect, getRedirectResult, signInWithEmailAndPassword, createUserWithEmailAndPassword, sendEmailVerification, sendPasswordResetEmail, verifyPasswordResetCode, confirmPasswordReset, signOut, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js";

const firebaseConfig = window.ERIKRAFT_FIREBASE_CONFIG || {};
const configured = Boolean(firebaseConfig.apiKey && firebaseConfig.authDomain && firebaseConfig.projectId && firebaseConfig.appId);
const $ = (id) => document.getElementById(id);
let auth = null;
let currentUser = null;
let mcpLoadedUserUid = null;
let mcpLoadPromise = null;
let accountUser = null;
let imageUrl = "";
let videoUrl = "";
let resultType = "image";
const FLUX_MODEL = "aoxo/flux.1dev-abliterated";
const COSMOS_MODEL = "DuoNeural/Cosmos3-Nano-Abliterated";
const QWEN_MODEL = "0bserverx/Qwen3.8-27B-Heretic-Abliterated-Uncensored-GGUF";
const QWEN_IMAGE_MODEL = "AtomicChat/Qwen-Image-2.1-Turbo-Uncensored-GGUF";
const MODEL_AVAILABILITY = { cosmosVideo: false, qwenText: false, qwenImage: false, imageToJson: false };

function canUseStudio(user) {
  const hasPasswordProvider = Boolean(user?.providerData?.some(({ providerId }) => providerId === "password"));
  return Boolean(user && (!hasPasswordProvider || user.emailVerified));
}

function updateStudioAccess(user) {
  const authenticated = canUseStudio(user);
  $("usage-notice")?.classList.toggle("hidden", authenticated);
  const generator = $("generator-form");
  const resultPanel = $("result-panel");
  const loginPanel = $("studio-login-panel");
  const resetPanel = $("studio-password-reset-panel");
  const historyPanel = $("history-panel");
  historyPanel?.classList.toggle("hidden", !authenticated);
  historyPanel?.setAttribute("aria-hidden", String(!authenticated));
  if (historyPanel) historyPanel.inert = !authenticated;
  generator.classList.toggle("hidden", !authenticated);
  generator.setAttribute("aria-hidden", String(!authenticated));
  generator.inert = !authenticated;
  resultPanel.classList.toggle("hidden", !authenticated);
  resultPanel.setAttribute("aria-hidden", String(!authenticated));
  resultPanel.inert = !authenticated;
  loginPanel.classList.toggle("hidden", authenticated || !resetPanel?.classList.contains("hidden"));
  if (authenticated) resetPanel?.classList.add("hidden");
  if (!authenticated) {
    imageUrl = "";
    $("generated-image").removeAttribute("src");
    $("generated-image").classList.add("hidden");
    $("generated-video").classList.add("hidden");
    $("generated-video").removeAttribute("src");
    $("generated-audio").classList.add("hidden");
    $("generated-audio").closest(".custom-audio-player")?.setAttribute("hidden", "");
    $("generated-audio").pause();
    $("generated-audio").removeAttribute("src");
    $("generated-text").classList.add("hidden");
    $("generated-text").textContent = "";
    videoUrl = "";
    imageUrl = "";
    resultType = "image";
    $("empty-result").classList.remove("hidden");
    $("loading-result").classList.add("hidden");
    $("download").disabled = true;
    $("result-status").textContent = languageText("ready_status");
    $("result-status").className = "result-status";
  } else {
    $("studio-auth-error").textContent = "";
    $("auth-modal").classList.add("hidden");
  }
}


async function historyRequest(method = "GET", body = undefined, id = "") {
  if (!currentUser) throw new Error("Authentication required.");
  const token = await currentUser.getIdToken();
  const response = await fetch("/api/history" + (id ? "?id=" + encodeURIComponent(id) : ""), {
    method, headers: { Authorization: "Bearer " + token, ...(body ? { "Content-Type": "application/json" } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}), cache: "no-store"
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "History request failed.");
  return data;
}
function historyText(key) {
  const en = document.documentElement.lang === "en";
  const copy = {
    loading:["Carregando histórico…","Loading history…"],
    empty:["Ainda não há itens salvos. Gere uma imagem, vídeo ou resposta de texto para começar.","No saved items yet. Generate an image, video, or text response to get started."],
    loadError:["Não foi possível carregar o histórico. Verifique a configuração do banco de dados.","Could not load history. Check the database configuration."],
    saveError:["O resultado está pronto, mas não foi possível salvá-lo no histórico.","The result is ready, but it could not be saved to history."],
    deleteError:["Não foi possível excluir este registro.","Could not delete this record."],
    deleted:["Registro excluído do histórico.","History record deleted."],
    deleteLabel:["Excluir do histórico","Delete from history"],
    deleteAll:["Apagar todo histórico","Delete all history"],
    deleteAllEyebrow:["AÇÃO IRREVERSÍVEL","IRREVERSIBLE ACTION"],
    deleteAllTitle:["Apagar todo o histórico?","Delete all history?"],
    deleteAllDesc:["Isso excluirá todas as suas criações e conversas salvas nesta conta. Outros usuários não serão afetados. Esta ação não pode ser desfeita.","This will delete all creations and conversations saved to your account. Other users will not be affected. This action cannot be undone."],
    deleteAllConfirm:["Apagar tudo","Delete everything"],
    deleteAllSuccess:["Todo o seu histórico foi excluído.","All your history has been deleted."],
    deleteAllError:["Não foi possível apagar todo o histórico.","Could not delete all history."],
    cancel:["Cancelar","Cancel"],
    user:["Você","You"], assistant:["IA","AI"],
    image:["Imagem","Image"], video:["Vídeo","Video"], audio:["Áudio","Audio"], text:["Conversa","Conversation"],
    generatedDate:["Gerado em","Generated on"], conversationDate:["Conversa em","Conversation on"]
  };
  return copy[key]?.[en ? 1 : 0] || key;
}
function formatAudioClock(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return "00:00";
  const value = Math.floor(seconds);
  return String(Math.floor(value / 60)).padStart(2, "0") + ":" + String(value % 60).padStart(2, "0");
}
function enhanceAudioPlayer(audio, variant = "") {
  if (!audio || audio.dataset.customAudioPlayer === "true") return audio?.closest(".custom-audio-player") || null;
  audio.dataset.customAudioPlayer = "true";
  const player = document.createElement("div");
  player.className = "custom-audio-player" + (variant ? " custom-audio-player-" + variant : "");
  player.hidden = audio.classList.contains("hidden");
  const toggle = document.createElement("button");
  toggle.type = "button";
  toggle.className = "custom-audio-toggle";
  toggle.setAttribute("aria-label", document.documentElement.lang === "en" ? "Play audio" : "Reproduzir áudio");
  const progress = document.createElement("input");
  progress.type = "range";
  progress.className = "custom-audio-progress";
  progress.min = "0";
  progress.max = "1000";
  progress.value = "0";
  progress.setAttribute("aria-label", document.documentElement.lang === "en" ? "Audio progress" : "Progresso do áudio");
  const clock = document.createElement("span");
  clock.className = "custom-audio-clock";
  clock.textContent = "00:00 / 00:00";
  const iconPath = (playing) => playing
    ? "M48 64C21.5 64 0 85.5 0 112v288c0 26.5 21.5 48 48 48h80c26.5 0 48-21.5 48-48V112c0-26.5-21.5-48-48-48H48zm272 0c-26.5 0-48 21.5-48 48v288c0 26.5 21.5 48 48 48h80c26.5 0 48-21.5 48-48V112c0-26.5-21.5-48-48-48h-80z"
    : "M424.4 214.7 72.4 6.6C43.8-10.3 0 6.1 0 39.9v432.2c0 33.8 43.8 50.2 72.4 33.3l352-208.1c31.4-18.6 31.4-64.1 0-82.6z";
  const update = () => {
    const duration = Number.isFinite(audio.duration) ? audio.duration : 0;
    clock.textContent = formatAudioClock(audio.currentTime) + " / " + formatAudioClock(duration);
    progress.value = String(duration ? Math.round(audio.currentTime / duration * 1000) : 0);
    progress.disabled = !duration;
  };
  const updateToggle = () => {
    const playing = !audio.paused && !audio.ended;
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 448 512");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("focusable", "false");
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("fill", "currentColor");
    path.setAttribute("d", iconPath(playing));
    svg.append(path);
    toggle.replaceChildren(svg);
    toggle.setAttribute("aria-label", playing
      ? (document.documentElement.lang === "en" ? "Pause audio" : "Pausar áudio")
      : (document.documentElement.lang === "en" ? "Play audio" : "Reproduzir áudio"));
  };
  audio.controls = false;
  audio.classList.remove("hidden");
  audio.classList.add("custom-audio-source");
  audio.parentNode?.insertBefore(player, audio);
  player.append(audio, toggle, progress, clock);
  toggle.append();
  toggle.addEventListener("click", () => {
    if (audio.paused) void audio.play().catch(() => {});
    else audio.pause();
  });
  progress.addEventListener("input", () => {
    if (Number.isFinite(audio.duration) && audio.duration > 0) audio.currentTime = Number(progress.value) / 1000 * audio.duration;
  });
  for (const eventName of ["loadedmetadata", "durationchange", "timeupdate", "seeked"]) audio.addEventListener(eventName, update);
  for (const eventName of ["play", "pause", "ended"]) audio.addEventListener(eventName, updateToggle);
  audio.addEventListener("loadedmetadata", () => { if (audio.src) player.hidden = false; });
  audio.addEventListener("emptied", () => { player.hidden = true; update(); });
  update();
  updateToggle();
  return player;
}

function formatHistoryDate(value) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  const locale = document.documentElement.lang === "en" ? "en-US" : "pt-BR";
  return new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(date);
}
function renderHistory(items) {
  const list = $("history-list"); list.replaceChildren();
  if (!items.length) { $("history-status").textContent = historyText("empty"); return; }
  $("history-status").textContent = "";
  for (const item of items) {
    const card = document.createElement("article"); card.className = "history-item";
    const preview = document.createElement("div"); preview.className = "history-preview";
    let historyAudio = null;
    if (item.type === "audio" && item.mediaUrl) {
      historyAudio = document.createElement("audio"); historyAudio.src = item.mediaUrl; historyAudio.preload = "metadata"; historyAudio.className = "history-audio-preview";
      const audioIcon = document.createElement("i"); audioIcon.className = "fa-solid fa-music"; audioIcon.setAttribute("aria-hidden", "true"); preview.append(audioIcon);
    } else if (item.type === "image" && item.mediaUrl) {
      const img = document.createElement("img"); img.src = item.mediaUrl; img.alt = item.prompt || historyText("image"); img.loading = "lazy"; preview.append(img);
    } else if (item.type === "video" && item.mediaUrl) {
      const video = document.createElement("video"); video.src = item.mediaUrl; video.controls = true; video.playsInline = true; video.preload = "metadata"; preview.append(video);
    } else { const icon = document.createElement("i"); icon.className = "fa-solid fa-comments"; icon.setAttribute("aria-hidden","true"); preview.append(icon); }
    const details = document.createElement("div"); details.className = "history-item-details";
    const kind = document.createElement("span"); kind.className = "history-kind"; kind.textContent = historyText(item.type === "image" ? "image" : item.type === "video" ? "video" : item.type === "audio" ? "audio" : "text");
    const prompt = document.createElement("textarea"); prompt.className = "history-prompt"; prompt.value = item.prompt || ""; prompt.readOnly = true; prompt.rows = 4; prompt.spellcheck = false; prompt.setAttribute("aria-label", document.documentElement.lang === "en" ? "Generation prompt (read-only; selectable and copyable)" : "Prompt da geração (somente leitura; selecione e copie)");
    const dateLabel = historyText(item.type === "text" ? "conversationDate" : "generatedDate");
    const timestamp = item.createdAt ? `${dateLabel}: ${formatHistoryDate(item.createdAt)}` : "";
    const meta = document.createElement("small"); meta.className = "history-item-meta"; meta.textContent = [item.model || "", timestamp].filter(Boolean).join(" · ");
    details.append(kind,prompt,meta);
    if (historyAudio) {
      details.append(historyAudio);
      enhanceAudioPlayer(historyAudio);
    }
    if (item.type === "text" && Array.isArray(item.messages) && item.messages.length) {
      const transcript = document.createElement("div"); transcript.className = "history-transcript";
      for (const message of item.messages) {
        const bubble = document.createElement("div"); bubble.className = "history-chat-message history-chat-" + (message.role === "assistant" ? "assistant" : "user");
        const speaker = document.createElement("span"); speaker.className = "history-chat-speaker"; speaker.textContent = historyText(message.role === "assistant" ? "assistant" : "user");
        const messageText = document.createElement("p"); messageText.className = "history-output"; messageText.textContent = message.text || "";
        bubble.append(speaker, messageText); transcript.append(bubble);
      }
      details.append(transcript);
    } else if (item.outputText) { const output = document.createElement("p"); output.className = "history-output"; output.textContent = item.outputText; details.append(output); }
    if (item.mediaUrl) { const open = document.createElement("a"); open.href = item.mediaUrl; open.target="_blank"; open.rel="noopener noreferrer"; open.className="history-open-link"; open.textContent=document.documentElement.lang==="en"?"Open media ↗":"Abrir mídia ↗"; details.append(open); }
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "history-delete";
    remove.setAttribute("aria-label", historyText("deleteLabel"));
    remove.title = historyText("deleteLabel");
    const removeIcon = document.createElement("i");
    removeIcon.className = "fa-solid fa-trash-can";
    removeIcon.setAttribute("aria-hidden", "true");
    remove.append(removeIcon);
    remove.addEventListener("click", async () => { remove.disabled=true; try { await historyRequest("DELETE",undefined,item._id); card.remove(); $("history-status").textContent=$("history-list").children.length ? historyText("deleted") : historyText("empty"); } catch { $("history-status").textContent=historyText("deleteError"); remove.disabled=false; } });
    card.append(preview,details,remove); list.append(card);
  }
}
async function loadHistory() {
  if (!currentUser) { $("history-list").replaceChildren(); $("history-status").textContent=""; return; }
  $("history-status").textContent=historyText("loading");
  try { const data=await historyRequest("GET"); renderHistory(Array.isArray(data.items)?data.items:[]); }
  catch { $("history-status").textContent=historyText("loadError"); }
}
async function saveHistoryEntry(type,prompt,model,fields={}) {
  try { await historyRequest("POST",{type,prompt,model,...fields}); await loadHistory(); }
  catch { $("history-status").textContent=historyText("saveError"); }
}
function collectQwenMessages() {
  return [...$("qwen-chat-thread").querySelectorAll(".qwen-chat-message")]
    .filter((message)=>!message.classList.contains("is-pending")&&!message.classList.contains("has-error"))
    .slice(-30).map((message)=>({role:message.dataset.role==="assistant"?"assistant":"user",text:message.querySelector(".qwen-message-content")?.textContent||""}));
}
$("history-refresh")?.addEventListener("click",()=>void loadHistory());
const historyDeleteAllModal = $("history-delete-all-modal");
const historyDeleteAllButton = $("history-delete-all");
const historyDeleteAllConfirm = $("history-delete-all-confirm");
const historyDeleteAllStatus = $("history-delete-all-status");
function closeHistoryDeleteAllDialog() {
  historyDeleteAllModal?.classList.add("hidden");
  historyDeleteAllStatus.textContent = "";
  if (historyDeleteAllButton && currentUser) historyDeleteAllButton.focus();
}
historyDeleteAllButton?.addEventListener("click", () => {
  if (!currentUser) return;
  historyDeleteAllStatus.textContent = "";
  historyDeleteAllConfirm.disabled = false;
  historyDeleteAllModal.classList.remove("hidden");
  historyDeleteAllConfirm.focus();
});
document.querySelectorAll("[data-history-delete-cancel], #history-delete-all-cancel").forEach((button) => button.addEventListener("click", closeHistoryDeleteAllDialog));
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && historyDeleteAllModal && !historyDeleteAllModal.classList.contains("hidden")) closeHistoryDeleteAllDialog();
});
historyDeleteAllConfirm?.addEventListener("click", async () => {
  if (!currentUser || historyDeleteAllConfirm.disabled) return;
  historyDeleteAllConfirm.disabled = true;
  historyDeleteAllButton.disabled = true;
  historyDeleteAllStatus.textContent = historyText("loading");
  try {
    await historyRequest("DELETE", { all: true });
    await loadHistory();
    historyDeleteAllStatus.textContent = historyText("deleteAllSuccess");
    window.setTimeout(closeHistoryDeleteAllDialog, 900);
  } catch {
    historyDeleteAllStatus.textContent = historyText("deleteAllError");
    historyDeleteAllConfirm.disabled = false;
  } finally {
    historyDeleteAllButton.disabled = false;
  }
});
$("voice-audio-remove")?.addEventListener("click", () => { clearVoiceAudio(); });

if (configured) {
  const app = initializeApp(firebaseConfig);
  auth = getAuth(app);
  onAuthStateChanged(auth, (user) => {
    accountUser = user;
    currentUser = canUseStudio(user) ? user : null;
    $("account-label").textContent = user ? (user.displayName || user.email || languageText("account_connected")) : languageText("account_visitor");
    $("login-open").classList.toggle("hidden", Boolean(currentUser));
    $("logout").classList.toggle("hidden", !user);
    updateStudioAccess(currentUser);
    mcpLoadedUserUid = null;
    if (modelSelect.value === QWEN_MODEL) void loadMcpServers(true);
    void loadHistory();
    if (user && !currentUser) {
      $("studio-auth-error").textContent = languageText("email_verification_required");
    }
  });
} else {
  // The translation dictionary is initialized below; setLanguage() will localize this fallback.
  $("account-label").textContent = "Visitante";
  $("login-open").classList.remove("hidden");
}

$("login-open").addEventListener("click", () => $("auth-modal").classList.remove("hidden"));
document.querySelectorAll("[data-close-modal]").forEach((el) => el.addEventListener("click", () => $("auth-modal").classList.add("hidden")));
$("logout").addEventListener("click", async () => { if (auth) await signOut(auth); });
function authErrorText(error) {
  const keyByCode = {
    "auth/unauthorized-domain": "auth_domain_error",
    "auth/invalid-email": "invalid_email",
    "auth/email-already-in-use": "email_already_in_use",
    "auth/weak-password": "weak_password",
    "auth/invalid-credential": "invalid_credentials",
    "auth/user-not-found": "invalid_credentials",
    "auth/wrong-password": "invalid_credentials",
    "auth/missing-password": "password_required",
    "auth/too-many-requests": "too_many_requests",
    "auth/network-request-failed": "network_error",
    "auth/popup-blocked": "auth_browser_unsupported",
    "auth/operation-not-supported-in-this-environment": "auth_browser_unsupported",
    "auth/web-storage-unsupported": "auth_storage_blocked",
    "auth/redirect-cancelled-by-user": "auth_cancelled",
    "auth/popup-closed-by-user": "auth_cancelled",
    "auth/cancelled-popup-request": "auth_in_progress",
    "auth/redirect-operation-pending": "auth_in_progress",
    "auth/operation-not-allowed": "auth_provider_disabled",
    "auth/account-exists-with-different-credential": "auth_account_conflict",
    "auth/redirect-result-missing": "auth_redirect_incomplete",
    "auth/expired-action-code": "reset_code_expired",
    "auth/invalid-action-code": "reset_code_invalid",
    "auth/invalid-oob-code": "reset_code_invalid"
  };
  return languageText(keyByCode[error?.code] || "auth_failed");
}

async function emailAuth(mode, emailId, passwordId, errorTarget) {
  $(errorTarget).textContent = "";
  if (auth) auth.languageCode = document.documentElement.lang === "en" ? "en" : "pt-BR";
  const email = $(emailId).value.trim();
  const password = $(passwordId)?.value || "";

  if (!auth) {
    $(errorTarget).textContent = languageText("auth_unavailable");
    return;
  }
  if (!email) {
    $(errorTarget).textContent = languageText("email_required");
    $(emailId).focus();
    return;
  }
  if (mode !== "reset" && !password) {
    $(errorTarget).textContent = languageText("password_required");
    $(passwordId).focus();
    return;
  }
  if (mode === "create" && password.length < 6) {
    $(errorTarget).textContent = languageText("weak_password");
    $(passwordId).focus();
    return;
  }

  const buttons = [...document.querySelectorAll(".email-auth-form button")];
  buttons.forEach((button) => { button.disabled = true; });
  try {
    if (mode === "create") {
      const credential = await createUserWithEmailAndPassword(auth, email, password);
      await sendEmailVerification(credential.user);
      await signOut(auth);
      $(errorTarget).textContent = languageText("verification_email_sent");
      return;
    } else if (mode === "reset") {
      showPasswordReset(email);
      return;
    } else {
      const credential = await signInWithEmailAndPassword(auth, email, password);
      if (!credential.user.emailVerified) {
        await sendEmailVerification(credential.user);
        await signOut(auth);
        $(errorTarget).textContent = languageText("email_verification_required");
        return;
      }
    }
  } catch (error) {
    console.error("Firebase email authentication failed:", error?.code || error?.message || error);
    if (mode === "reset" && error?.code === "auth/user-not-found") {
      $(errorTarget).textContent = languageText("reset_email_sent");
    } else if (mode === "reset") {
      $(errorTarget).textContent = error?.code ? authErrorText(error) : languageText("reset_email_failed");
    } else {
      $(errorTarget).textContent = authErrorText(error);
    }
  } finally {
    buttons.forEach((button) => { button.disabled = false; });
  }
}

function showPasswordReset(email = "") {
  const resetPanel = $("studio-password-reset-panel");
  const loginPanel = $("studio-login-panel");
  if (!resetPanel || !loginPanel) return;
  $("auth-modal").classList.add("hidden");
  loginPanel.classList.add("hidden");
  resetPanel.classList.remove("hidden");
  $("studio-reset-email").value = email || $("studio-reset-email").value;
  $("studio-reset-status").textContent = "";
  const params = new URLSearchParams(window.location.search);
  if (params.get("mode") === "resetPassword" && params.get("oobCode")) {
    $("studio-reset-code").value = window.location.href;
    $("studio-reset-status").textContent = languageText("reset_link_detected");
  }
  $("studio-reset-email").focus();
}

function hidePasswordReset() {
  $("studio-password-reset-panel")?.classList.add("hidden");
  $("studio-login-panel")?.classList.remove("hidden");
  $("studio-auth-error").textContent = "";
  $("studio-email").focus();
}

async function sendPasswordReset() {
  const status = $("studio-reset-status");
  const email = $("studio-reset-email").value.trim();
  status.textContent = "";
  if (!auth) { status.textContent = languageText("auth_unavailable"); return; }
  if (!email) { status.textContent = languageText("email_required"); $("studio-reset-email").focus(); return; }
  const button = $("studio-reset-send");
  button.disabled = true;
  try {
    auth.languageCode = document.documentElement.lang === "en" ? "en" : "pt-BR";
    await sendPasswordResetEmail(auth, email);
    status.textContent = languageText("reset_email_sent");
  } catch (error) {
    console.error("Firebase password-reset email failed:", error?.code || error?.message || error);
    status.textContent = error?.code === "auth/user-not-found"
      ? languageText("reset_email_sent")
      : authErrorText(error);
  } finally {
    button.disabled = false;
  }
}

function extractResetCode(value) {
  const input = value.trim();
  if (!input) return "";
  try {
    const parsed = new URL(input, window.location.origin);
    return parsed.searchParams.get("oobCode") || input;
  } catch {
    return input;
  }
}

async function completePasswordReset(event) {
  event.preventDefault();
  const status = $("studio-reset-status");
  const email = $("studio-reset-email").value.trim().toLowerCase();
  const code = extractResetCode($("studio-reset-code").value);
  const password = $("studio-reset-password").value;
  const confirmation = $("studio-reset-password-confirm").value;
  status.textContent = "";
  if (!auth) { status.textContent = languageText("auth_unavailable"); return; }
  if (!email) { status.textContent = languageText("email_required"); $("studio-reset-email").focus(); return; }
  if (!code) { status.textContent = languageText("reset_code_required"); $("studio-reset-code").focus(); return; }
  if (password.length < 6) { status.textContent = languageText("weak_password"); $("studio-reset-password").focus(); return; }
  if (password !== confirmation) { status.textContent = languageText("reset_password_mismatch"); $("studio-reset-password-confirm").focus(); return; }

  const button = $("studio-reset-confirm");
  button.disabled = true;
  try {
    const verifiedEmail = (await verifyPasswordResetCode(auth, code)).trim().toLowerCase();
    if (verifiedEmail !== email) {
      status.textContent = languageText("reset_email_mismatch");
      $("studio-reset-email").focus();
      return;
    }
    await confirmPasswordReset(auth, code, password);
    status.textContent = languageText("reset_password_success");
    $("studio-reset-password").value = "";
    $("studio-reset-password-confirm").value = "";
    $("studio-reset-code").value = "";
    window.history.replaceState({}, document.title, window.location.pathname + window.location.hash);
    window.setTimeout(hidePasswordReset, 1400);
  } catch (error) {
    console.error("Firebase password reset failed:", error?.code || error?.message || error);
    const codeKey = error?.code === "auth/expired-action-code" ? "reset_code_expired"
      : error?.code === "auth/invalid-action-code" || error?.code === "auth/missing-oob-code" ? "reset_code_invalid"
      : "";
    status.textContent = codeKey ? languageText(codeKey) : authErrorText(error);
  } finally {
    button.disabled = false;
  }
}

const OAUTH_REDIRECT_CONTEXT_KEY = "erikraft-ai-oauth-redirect-context";

function mobileOAuthRedirectPreferred() {
  const userAgent = navigator.userAgent || "";
  // Full-page redirects are more reliable than popups in mobile browsers,
  // especially Firefox for Android where popup windows and cross-site storage
  // may be restricted by tracking protection.
  return /Android|iPhone|iPad|iPod|Mobile/i.test(userAgent);
}

function saveOAuthRedirectContext(errorTarget) {
  try {
    sessionStorage.setItem(OAUTH_REDIRECT_CONTEXT_KEY, errorTarget === "auth-error" ? "modal" : "studio");
  } catch {
    // The redirect still works if browser storage is disabled; only error placement falls back.
  }
}

function readOAuthRedirectContext() {
  try {
    const context = sessionStorage.getItem(OAUTH_REDIRECT_CONTEXT_KEY);
    return context === "modal" || context === "studio" ? context : "";
  } catch {
    return "";
  }
}

function clearOAuthRedirectContext() {
  try { sessionStorage.removeItem(OAUTH_REDIRECT_CONTEXT_KEY); } catch {}
}

function presentOAuthError(error, context = "studio") {
  const target = context === "modal" ? "auth-error" : "studio-auth-error";
  if (context === "modal") $("auth-modal").classList.remove("hidden");
  $(target).textContent = authErrorText(error);
}

async function consumeOAuthRedirectResult() {
  if (!auth) return;
  const context = readOAuthRedirectContext();
  try {
    const result = await getRedirectResult(auth);
    clearOAuthRedirectContext();
    if (result?.user || auth.currentUser) return;
    if (context) {
      presentOAuthError({ code: "auth/redirect-result-missing" }, context);
    }
  } catch (error) {
    clearOAuthRedirectContext();
    console.error("Firebase OAuth redirect sign-in failed:", error?.code || error?.message || error);
    if (auth.currentUser) return;
    presentOAuthError(error, context || "studio");
  }
}

async function login(provider, errorTarget = "auth-error") {
  $("auth-error").textContent = "";
  $("studio-auth-error").textContent = "";
  if (!auth) {
    $(errorTarget).textContent = languageText("auth_unavailable");
    return;
  }

  const buttons = [...document.querySelectorAll(".provider-button")];
  buttons.forEach((button) => { button.disabled = true; });
  const context = errorTarget === "auth-error" ? "modal" : "studio";
  try {
    if (mobileOAuthRedirectPreferred()) {
      saveOAuthRedirectContext(errorTarget);
      await signInWithRedirect(auth, provider);
      return;
    }
    try {
      await signInWithPopup(auth, provider);
    } catch (error) {
      // Only fall back when the popup could not be opened. A user explicitly
      // closing a popup should not unexpectedly trigger a full-page navigation.
      if (["auth/popup-blocked", "auth/operation-not-supported-in-this-environment"].includes(error?.code)) {
        saveOAuthRedirectContext(errorTarget);
        await signInWithRedirect(auth, provider);
        return;
      }
      throw error;
    }
  } catch (error) {
    clearOAuthRedirectContext();
    console.error("Firebase OAuth sign-in failed:", error?.code || error?.message || error);
    $(errorTarget).textContent = authErrorText(error);
  } finally {
    buttons.forEach((button) => { button.disabled = false; });
  }
}
$("studio-email-auth-form").addEventListener("submit", (event) => {
  event.preventDefault();
  emailAuth("signin", "studio-email", "studio-password", "studio-auth-error");
});
$("studio-email-create").addEventListener("click", () => emailAuth("create", "studio-email", "studio-password", "studio-auth-error"));
$("studio-email-reset").addEventListener("click", () => showPasswordReset($("studio-email").value.trim()));
$("studio-reset-send").addEventListener("click", () => void sendPasswordReset());
$("studio-reset-form").addEventListener("submit", completePasswordReset);
$("studio-reset-back").addEventListener("click", hidePasswordReset);
$("modal-email-auth-form").addEventListener("submit", (event) => {
  event.preventDefault();
  emailAuth("signin", "modal-email", "modal-password", "auth-error");
});
$("modal-email-create").addEventListener("click", () => emailAuth("create", "modal-email", "modal-password", "auth-error"));
$("modal-email-reset").addEventListener("click", () => showPasswordReset($("modal-email").value.trim()));

$("google-login").addEventListener("click", () => login(new GoogleAuthProvider()));
$("github-login").addEventListener("click", () => login(new GithubAuthProvider()));
$("modal-yahoo-login").addEventListener("click", () => login(new OAuthProvider("yahoo.com")));
$("studio-google-login").addEventListener("click", () => login(new GoogleAuthProvider(), "studio-auth-error"));
$("studio-github-login").addEventListener("click", () => login(new GithubAuthProvider(), "studio-auth-error"));
$("studio-yahoo-login").addEventListener("click", () => login(new OAuthProvider("yahoo.com"), "studio-auth-error"));

const promptInput = $("prompt");
const modelSelect = $("model-select");
const QWYTHOS_MODEL = "fluffy12222/Qwythos-9B-Claude-Mythos-5-1M-heretic-abliterated";
const IMAGE_TO_JSON_MODEL = "erikraft/image-to-json-prompt";
const VOICE_CLONE_MODEL = "tonyassi/voice-clone";
let voiceAudioDataUrl = "";
let voiceAudioObjectUrl = "";
let voiceRecorder = null;
let voiceRecorderStream = null;
let voiceRecorderChunks = [];
let voiceRecordingStartedAt = 0;

function selectedTask(model = modelSelect.value) {
  if (model === VOICE_CLONE_MODEL) return "voice";
  if (model === QWYTHOS_MODEL) return "image-edit";
  if (model === IMAGE_TO_JSON_MODEL) return "image-to-json";
  if (model === COSMOS_MODEL) return "video";
  if (model === QWEN_MODEL) return "text";
  return "image";
}

function modelButtonLabel(model = modelSelect.value) {
  const english = document.documentElement.lang === "en";
  const task = selectedTask(model);
  if (task === "voice") return english ? "Clone voice and generate audio" : "Clonar voz e gerar áudio";
  if (task === "image-to-json") return languageText("image_to_json_button");
  if (task === "image-edit") return languageText("qwythos_image_button");
  if (task === "video") return english ? "Generate short video" : "Gerar vídeo curto";
  if (task === "text") return english ? "Ask Qwen" : "Perguntar ao Qwen";
  return languageText("generate");
}

function updateModelSelection() {
  const model = modelSelect.value;
  const task = selectedTask(model);
  const english = document.documentElement.lang === "en";
  const isQwythos = task === "image-edit";
  const isImageToJson = task === "image-to-json";
  const isReferenceMode = isQwythos || isImageToJson;
  const isCosmos = task === "video";
  const isQwen = task === "text";
  const isQwenImage = model === QWEN_IMAGE_MODEL;
  const isVoice = task === "voice";
  const mcpPanel = $("qwen-mcp-panel");
  if (mcpPanel) {
    mcpPanel.hidden = !isQwen;
    mcpPanel.classList.toggle("hidden", !isQwen);
    mcpPanel.setAttribute("aria-hidden", String(!isQwen));
  }
  if (isQwen && currentUser) void loadMcpServers();
  const studioGrid = $("studio-grid");
  studioGrid.classList.toggle("is-chatbot", isQwen);
  const resultStage = $("result-stage");
  resultStage.classList.toggle("is-video-result", isCosmos);
  resultStage.classList.toggle("is-chat-result", isQwen);
  resultStage.classList.toggle("is-audio-result", isVoice);
  // Keep the Qwen composer inside the conversation stage; restore it for every other task.
  const generatorForm = $("generator-form");
  if (isQwen) {
    if (generatorForm.parentElement !== resultStage) resultStage.appendChild(generatorForm);
    generatorForm.classList.add("is-chat-composer");
  } else {
    if (generatorForm.parentElement !== studioGrid) studioGrid.insertBefore(generatorForm, $("result-panel"));
    generatorForm.classList.remove("is-chat-composer");
  }
  $("empty-title").textContent = isImageToJson ? languageText("image_to_json_result_title") : isVoice ? (english ? "Your cloned voice audio starts here" : "O áudio da voz clonada aparecerá aqui") : isCosmos ? languageText("video_empty_title") : isQwen ? languageText("qwen_empty_title") : languageText("empty_title");
  $("empty-desc").textContent = isImageToJson ? languageText("image_to_json_help") : isVoice ? (english ? "Upload or record a voice sample, write the text, and generate speech." : "Envie ou grave uma amostra de voz, escreva o texto e gere a fala.") : isCosmos ? languageText("video_empty_desc") : isQwen ? languageText("qwen_empty_desc") : languageText("empty_desc");
  $("empty-result").classList.toggle("task-empty-no-image", isCosmos || isQwen || isVoice || isImageToJson);
  $("selected-model-label").textContent = model;
  const labels = {
    [FLUX_MODEL]: english ? "FLUX.1-dev Abliterated — Image generation" : "FLUX.1-dev Abliterated — Gerar imagens",
    [IMAGE_TO_JSON_MODEL]: english ? "Image → JSON prompt (detailed visual analysis)" : "Imagem → Prompt JSON (análise visual detalhada)",
    [QWYTHOS_MODEL]: english ? "Qwythos — Image-to-image editing" : "Qwythos — Edição imagem para imagem",
    [COSMOS_MODEL]: english ? "Cosmos3 Nano — Video generation (experimental)" : "Cosmos3 Nano — Gerar vídeos (experimental)",
    [QWEN_MODEL]: english ? "Qwen3.8 27B — Chatbot (experimental)" : "Qwen3.8 27B — Chatbot (experimental)",
    [QWEN_IMAGE_MODEL]: english ? "Qwen Image 2.1 Turbo — Image generation (experimental)" : "Qwen Image 2.1 Turbo — Gerar imagens (experimental)",
    [VOICE_CLONE_MODEL]: english ? "XTTS-v2 — Voice / audio" : "XTTS-v2 — Voz / áudio"
  };
  for (const option of modelSelect.options) if (labels[option.value]) option.textContent = labels[option.value];
  $("selected-model-label").textContent = labels[model] || model;
  $("image-options-row").classList.toggle("hidden", isCosmos || isQwen || isVoice || isImageToJson);
  $("quality")?.closest(".field")?.classList.toggle("hidden", isQwenImage);
  $("prompt").previousElementSibling.textContent = isVoice ? (english ? "Text to speak" : "Texto para falar") : languageText("prompt_label");
  $("prompt").placeholder = isVoice ? (english ? "Write the text for the cloned voice to speak..." : "Escreva o texto que a voz clonada deverá falar...") : languageText("prompt_placeholder");
  $("prompt").setAttribute("aria-label", isVoice ? (english ? "Text to speak" : "Texto para falar") : languageText("prompt_label"));
  $("prompt").required = !isImageToJson;
  $("prompt").classList.toggle("hidden", isImageToJson);
  $("prompt").previousElementSibling.classList.toggle("hidden", isImageToJson);
  $("prompt").parentElement.querySelector(".field-footer")?.classList.toggle("hidden", isImageToJson);
  
  const qwythosInputPanel = $("qwythos-image-input");
  qwythosInputPanel.classList.toggle("hidden", !isReferenceMode);
  qwythosInputPanel.hidden = !isReferenceMode;
  qwythosInputPanel.setAttribute("aria-hidden", String(!isReferenceMode));
  qwythosInputPanel.querySelector("label").textContent = isImageToJson ? languageText("image_to_json_prompt_label") : languageText("reference_image_label");
  qwythosInputPanel.querySelector(".reference-image-dropzone strong").textContent = isImageToJson ? languageText("image_to_json_drop_title") : languageText("reference_drop_title");
  qwythosInputPanel.querySelector(".reference-image-dropzone > span").textContent = isImageToJson ? languageText("image_to_json_drop_hint") : languageText("reference_drop_hint");
  qwythosInputPanel.querySelector("p.small-note").textContent = isImageToJson ? languageText("image_to_json_reference_help") : languageText("reference_image_help");
  const voiceInputPanel = $("voice-clone-input");
  voiceInputPanel.classList.toggle("hidden", !isVoice);
  voiceInputPanel.hidden = !isVoice;
  voiceInputPanel.setAttribute("aria-hidden", String(!isVoice));
  $("generate").querySelector("span").textContent = modelButtonLabel(model);
  const taskBadges = english
    ? { image: "TEXT → IMAGE", "image-edit": "REFERENCE → EDIT", "image-to-json": "IMAGE → JSON", video: "TEXT → VIDEO", text: "TEXT → TEXT", voice: "VOICE CLONING → AUDIO" }
    : { image: "TEXTO → IMAGEM", "image-edit": "REFERÊNCIA → EDIÇÃO", "image-to-json": "IMAGEM → JSON", video: "TEXTO → VÍDEO", text: "TEXTO → TEXTO", voice: "CLONAGEM DE VOZ → ÁUDIO" };
  $("model-task-badge").textContent = taskBadges[task];
  $("model-help").textContent = isVoice
    ? (english ? "XTTS-v2 clones a voice from a short reference audio sample and synthesizes the text above. Upload a file or record a sample in your browser; the upstream Space currently generates English speech." : "O XTTS-v2 clona uma voz a partir de uma amostra de áudio e sintetiza o texto acima. Envie um arquivo ou grave uma amostra no navegador; o Space de referência gera fala em inglês.")
    : isImageToJson
      ? languageText("image_to_json_help")
    : isQwythos
    ? languageText("qwythos_help")
    : isCosmos
      ? (english ? "Cosmos3 Nano generates a short video from text. The Space limits the first attempt to 16 frames at 256×256 and checks VRAM/disk before loading." : "Cosmos3 Nano cria um vídeo curto a partir do texto. O Space limita a tentativa a 16 quadros em 256×256 e verifica VRAM/disco antes de carregar.")
      : isQwen
        ? (english ? "Qwen3.8 is a third-party 27B text model. It uses a low-memory GGUF quantization on CPU only to avoid GPU OOM; responses can be slow and quality is reduced." : "Qwen3.8 é um modelo de texto de terceiros com 27B parâmetros. Usa uma quantização GGUF de menor memória somente na CPU para evitar falta de VRAM; respostas podem ser lentas e a qualidade é reduzida.")
        : isQwenImage
          ? (english ? "Qwen Image 2.1 Turbo uses the linked uncensored Qwen3-VL GGUF text encoder with the matching Turbo denoiser and Qwen Image 2.1 VAE. Turbo sampling is fixed at 8 steps; CUDA and available GPU memory are required." : "Qwen Image 2.1 Turbo usa o encoder de texto Qwen3-VL GGUF do repositório indicado, junto do denoiser Turbo correspondente e do VAE Qwen Image 2.1. A amostragem Turbo é fixa em 8 passos; exige CUDA e memória de GPU disponível.")
          : languageText("model_help");
  const enabled = isCosmos ? MODEL_AVAILABILITY.cosmosVideo : isQwen ? MODEL_AVAILABILITY.qwenText : isQwenImage ? MODEL_AVAILABILITY.qwenImage : isImageToJson ? MODEL_AVAILABILITY.imageToJson : true;
  $("model-runtime-pill").textContent = isVoice
    ? "Hugging Face Space · XTTS-v2"
    : isCosmos
    ? (enabled ? (english ? "Configured · runtime checks apply" : "Configurado · sujeito às verificações do runtime") : (english ? "Unavailable · backend secret required" : "Indisponível · requer segredo do backend"))
    : isQwen
      ? (enabled ? (english ? "Configured · runtime checks apply" : "Configurado · sujeito às verificações do runtime") : (english ? "Unavailable · backend secret required" : "Indisponível · requer segredo do backend"))
      : isQwenImage
        ? (enabled ? (english ? "Configured · CUDA/runtime checks apply" : "Configurado · sujeito às verificações de CUDA/runtime") : (english ? "Unavailable · backend/engine configuration required" : "Indisponível · requer configuração do backend/mecanismo"))
        : isImageToJson
          ? (enabled ? (english ? "Configured · vision model" : "Configurado · modelo visual") : (english ? "Unavailable · backend secret required" : "Indisponível · requer segredo do backend"))
          : (english ? "Available · provider limits apply" : "Disponível · sujeito aos limites do provedor");
  $("model-runtime-notice").textContent = isVoice
    ? (english ? "Uses Whisper to detect the spoken language in your reference audio, then multilingual XTTS-v2 to synthesize in that language—not the website language. Availability and queue time depend on Hugging Face; only clone voices you have permission to use." : "Usa o Whisper para detectar o idioma falado no áudio de referência e o XTTS-v2 multilíngue para sintetizar nesse idioma — não no idioma do site. A fila e a disponibilidade dependem do Hugging Face; clone apenas vozes que você tem autorização para usar.")
    : isImageToJson
      ? (enabled ? languageText("image_to_json_reference_help") : (english ? "Unavailable until HF_SPACE_ID and the shared HF_SPACE_API_SECRET are configured in Vercel and the Space." : "Indisponível até configurar HF_SPACE_ID e o segredo HF_SPACE_API_SECRET no Vercel e no Space."))
    : isCosmos
    ? (english
        ? (enabled ? "The backend is configured to call Cosmos. The Space still checks its feature flag, available VRAM and disk at runtime; successful inference is not guaranteed." : "Unavailable until the backend API secret is configured. The Space also requires its Cosmos feature flag, suitable VRAM and enough disk space.")
        : (enabled ? "O backend está configurado para chamar o Cosmos. O Space ainda verifica a flag do modelo, a VRAM e o disco disponíveis; a inferência não é garantida." : "Indisponível até configurar o segredo da API no backend. O Space também exige a flag do Cosmos, VRAM compatível e espaço em disco suficiente."))
    : isQwen
      ? (english
          ? (enabled ? "The backend is configured to call Qwen. The Space still checks its feature flag, CPU runtime, available RAM and disk before inference; responses may be slow." : "Unavailable until the backend API secret is configured. The Space also requires its Qwen feature flag, CPU runtime, enough RAM and disk.")
          : (enabled ? "O backend está configurado para chamar o Qwen. O Space ainda verifica a flag do modelo, o runtime de CPU, a RAM e o disco antes de inferir; as respostas podem demorar." : "Indisponível até configurar o segredo da API no backend. O Space também exige a flag do Qwen, runtime de CPU, RAM e disco suficientes.")
        )
      : isQwenImage
        ? (english
            ? (enabled ? "Qwen Image uses a CUDA-enabled stable-diffusion.cpp engine and about 10 GiB of model weights. Free GPU memory, cache disk, model downloads, and the Hugging Face queue can delay or prevent a run." : "Unavailable until the backend shared secret and Qwen Image feature flag are configured. The Space also needs its CUDA engine, enough GPU memory, and cache disk.")
            : (enabled ? "Qwen Image usa o mecanismo stable-diffusion.cpp com CUDA e cerca de 10 GiB de pesos. A memória livre da GPU, o disco de cache, os downloads do modelo e a fila do Hugging Face podem atrasar ou impedir a execução." : "Indisponível até configurar o segredo compartilhado do backend e a flag Qwen Image. O Space também precisa do mecanismo CUDA, memória de GPU e disco de cache suficientes."))
      : isQwythos
      ? languageText("qwythos_runtime_notice")
      : languageText("model_runtime_notice");
  $("result-title").textContent = isImageToJson ? languageText("image_to_json_result_title") : isVoice ? (english ? "Generated voice audio" : "Áudio de voz gerado") : isCosmos ? languageText("video_result_title") : isQwen ? languageText("qwen_chat_title") : languageText("result_title");
  $("download").classList.toggle("hidden", isQwen || isImageToJson);
  $("copy-json").classList.add("hidden");
  $("download-json").classList.add("hidden");
  $("download").setAttribute("aria-label", isVoice ? (english ? "Download audio" : "Baixar áudio") : isCosmos ? (english ? "Download video" : "Baixar vídeo") : (english ? "Download image" : "Baixar imagem"));
  $("download").title = $("download").getAttribute("aria-label");
  $("download").disabled = true;
  $("generated-image").classList.add("hidden");
  
  $("generated-video").classList.add("hidden");
  $("generated-audio").classList.add("hidden");
  $("generated-text").classList.add("hidden");
  $("generated-text").textContent = "";
  $("qwythos-result-text").classList.add("hidden");
  $("qwen-chat-thread").classList.toggle("hidden", !isQwen || !$("qwen-chat-thread").children.length);
  $("empty-result").classList.toggle("hidden", isQwen && $("qwen-chat-thread").children.length > 0);
  $("result-status").textContent = languageText("ready_status");
  $("result-status").className = "result-status";
}
function normalizeModelSearch(value) {
  return String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
}
function filterModels() {
  const query = normalizeModelSearch($("model-search")?.value);
  const task = $("model-task-filter")?.value || "all";
  let matches = 0;
  for (const option of modelSelect.options) {
    const taskMatch = task === "all" || option.dataset.task === task || (task === "text" && option.dataset.task === "chatbot") || (task === "chatbot" && option.dataset.task === "chatbot");
    const haystack = normalizeModelSearch([option.textContent, option.value, option.dataset.search].join(" "));
    const queryMatch = !query || query.split(/\s+/).every((term) => haystack.includes(term));
    option.hidden = !(taskMatch && queryMatch);
    if (!option.hidden) matches++;
  }
  const status = $("model-filter-status");
  if (status) status.textContent = matches ? String(matches) + " " + languageText("model_filter_count") : languageText("model_filter_empty");
}
function mcpStatus(message, kind = "") {
  const status = $("qwen-mcp-status");
  if (!status) return;
  status.textContent = message;
  status.className = "small-note qwen-mcp-status" + (kind ? " is-" + kind : "");
}

async function mcpRequest(method, body = null, query = "") {
  if (!currentUser) throw new Error(languageText("mcp_auth_required"));
  const headers = { Authorization: "Bearer " + await currentUser.getIdToken() };
  if (body) headers["Content-Type"] = "application/json";
  const response = await fetch("/api/mcp-servers" + query, {
    method,
    headers,
    ...(body ? { body: JSON.stringify(body) } : {}),
    cache: "no-store"
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || languageText("mcp_load_error"));
  return data;
}

function renderMcpServers(servers) {
  const list = $("qwen-mcp-list");
  if (!list) return;
  list.replaceChildren();
  if (!servers.length) {
    const empty = document.createElement("p");
    empty.className = "small-note";
    empty.textContent = languageText("mcp_empty");
    list.appendChild(empty);
    return;
  }
  for (const server of servers) {
    const card = document.createElement("article");
    card.className = "qwen-mcp-server";
    const copy = document.createElement("div");
    copy.className = "qwen-mcp-server-copy";
    const title = document.createElement("strong");
    title.textContent = server.name;
    const description = document.createElement("p");
    description.textContent = server.description || (document.documentElement.lang === "en" ? "Custom MCP server" : "Servidor MCP personalizado");
    const url = document.createElement("p");
    url.className = "qwen-mcp-server-url";
    url.textContent = server.url;
    const metadata = document.createElement("p");
    metadata.textContent = (server.connection === "tunnel" ? languageText("mcp_connection_tunnel") : languageText("mcp_connection_url"))
      + " · " + (server.authMode === "OAUTH" ? languageText("mcp_auth_oauth") : server.authMode === "MIXED" ? languageText("mcp_auth_mixed") : languageText("mcp_auth_none"))
      + " · " + (server.allowWriteTools ? languageText("mcp_write_enabled") : languageText("mcp_read_only_enabled"));
    copy.append(title, description, url, metadata);
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "qwen-mcp-delete";
    remove.textContent = languageText("mcp_delete");
    remove.addEventListener("click", async () => {
      if (!window.confirm(languageText("mcp_delete_confirm"))) return;
      remove.disabled = true;
      try {
        await mcpRequest("DELETE", { id: server.id }, "?id=" + encodeURIComponent(server.id));
        mcpStatus(languageText("mcp_deleted"), "success");
        await loadMcpServers(true);
      } catch (error) {
        mcpStatus(error?.message || languageText("mcp_load_error"), "error");
        remove.disabled = false;
      }
    });
    card.append(copy, remove);
    list.appendChild(card);
  }
}

async function loadMcpServers(force = false) {
  if (!currentUser) {
    $("qwen-mcp-list")?.replaceChildren();
    mcpLoadedUserUid = null;
    return;
  }
  if (!force && mcpLoadedUserUid === currentUser.uid) return;
  if (mcpLoadPromise) return mcpLoadPromise;
  const uid = currentUser.uid;
  mcpLoadPromise = (async () => {
    try {
      const data = await mcpRequest("GET");
      if (currentUser?.uid !== uid) return;
      renderMcpServers(Array.isArray(data.servers) ? data.servers : []);
      mcpLoadedUserUid = uid;
    } catch (error) {
      mcpStatus(error?.message || languageText("mcp_load_error"), "error");
    } finally {
      mcpLoadPromise = null;
    }
  })();
  return mcpLoadPromise;
}

$("qwen-mcp-add-toggle")?.addEventListener("click", () => {
  const form = $("qwen-mcp-form");
  const opening = form.hidden;
  form.hidden = !opening;
  form.classList.toggle("hidden", !opening);
  if (opening) $("qwen-mcp-name").focus();
});
$("qwen-mcp-cancel")?.addEventListener("click", () => {
  $("qwen-mcp-form").hidden = true;
  $("qwen-mcp-form").classList.add("hidden");
  $("qwen-mcp-token").value = "";
  $("qwen-mcp-trust").checked = false;
  $("qwen-mcp-write-trust").checked = false;
  mcpStatus("");
});
function updateMcpTunnelNote() {
  const note = $("qwen-mcp-tunnel-note");
  const active = $("qwen-mcp-connection")?.value === "tunnel";
  if (!note) return;
  note.hidden = !active;
  note.classList.toggle("hidden", !active);
}
$("qwen-mcp-connection")?.addEventListener("change", updateMcpTunnelNote);

$("qwen-mcp-auth")?.addEventListener("change", () => {
  const mode = $("qwen-mcp-auth").value;
  const token = $("qwen-mcp-token");
  token.disabled = mode === "NONE";
  token.required = mode === "OAUTH";
  if (mode === "NONE") token.value = "";
});
$("qwen-mcp-save")?.addEventListener("click", async () => {
  const name = $("qwen-mcp-name").value.trim();
  const urlInput = $("qwen-mcp-url");
  const url = urlInput.value.trim();
  const authMode = $("qwen-mcp-auth").value;
  const token = $("qwen-mcp-token").value.trim();
  if (!name) return mcpStatus(languageText("mcp_name_required"), "error");
  if (!url) return mcpStatus(languageText("mcp_url_required"), "error");
  if (!urlInput.checkValidity()) {
    urlInput.reportValidity();
    return;
  }
  if (!$("qwen-mcp-trust").checked) return mcpStatus(languageText("mcp_trust_required"), "error");
  if (authMode === "OAUTH" && !token) return mcpStatus(languageText("mcp_token_label"), "error");
  const save = $("qwen-mcp-save");
  save.disabled = true;
  mcpStatus(languageText("mcp_connecting"));
  try {
    await mcpRequest("POST", {
      name,
      description: $("qwen-mcp-description").value.trim(),
      connection: $("qwen-mcp-connection").value,
      url,
      authMode,
      token: authMode === "NONE" ? "" : token,
      allowWriteTools: $("qwen-mcp-write-trust").checked,
      acknowledged: true
    });
    $("qwen-mcp-name").value = "";
    $("qwen-mcp-description").value = "";
    $("qwen-mcp-connection").value = "url";
    updateMcpTunnelNote();
    $("qwen-mcp-url").value = "";
    $("qwen-mcp-auth").value = "OAUTH";
    $("qwen-mcp-form").hidden = true;
    $("qwen-mcp-form").classList.add("hidden");
    $("qwen-mcp-token").value = "";
    $("qwen-mcp-trust").checked = false;
    $("qwen-mcp-write-trust").checked = false;
    $("qwen-mcp-token").disabled = false;
    mcpStatus(languageText("mcp_connected"), "success");
    mcpLoadedUserUid = null;
    await loadMcpServers(true);
  } catch (error) {
    mcpStatus(error?.message || languageText("mcp_load_error"), "error");
  } finally {
    save.disabled = false;
  }
});

modelSelect.addEventListener("change", updateModelSelection);
$("model-search")?.addEventListener("input", filterModels);
$("model-task-filter")?.addEventListener("change", filterModels);

async function loadModelAvailability() {
  try {
    const response = await fetch("/api/models", { cache: "no-store" });
    if (!response.ok) throw new Error("model availability not provided");
    const data = await response.json();
    MODEL_AVAILABILITY.cosmosVideo = data?.models?.[COSMOS_MODEL] === true;
    MODEL_AVAILABILITY.qwenText = data?.models?.[QWEN_MODEL] === true;
    MODEL_AVAILABILITY.qwenImage = data?.models?.[QWEN_IMAGE_MODEL] === true;
    MODEL_AVAILABILITY.imageToJson = data?.models?.[IMAGE_TO_JSON_MODEL] === true;
  } catch {
    MODEL_AVAILABILITY.cosmosVideo = false;
    MODEL_AVAILABILITY.qwenText = false;
    MODEL_AVAILABILITY.qwenImage = false;
    MODEL_AVAILABILITY.imageToJson = false;
  }
  const cosmosOption = [...modelSelect.options].find((o) => o.value === COSMOS_MODEL);
  const qwenOption = [...modelSelect.options].find((o) => o.value === QWEN_MODEL);
  // Keep all models selectable so the user can inspect each task's inputs and requirements.
  // The runtime pill explains missing backend configuration; the Worker remains fail-closed.
  updateModelSelection();
}
void loadModelAvailability();
const MAX_VOICE_AUDIO_BYTES = 3 * 1024 * 1024;
const SUPPORTED_VOICE_AUDIO_TYPES = new Set([
  "audio/wav", "audio/x-wav", "audio/mpeg", "audio/mp3",
  "audio/ogg", "audio/webm", "audio/mp4", "audio/x-m4a"
]);
const voiceAudioInput = $("voice-audio-input");
const voiceAudioPreview = $("voice-audio-preview");
const voiceAudioPlayer = enhanceAudioPlayer(voiceAudioPreview, "voice");
const generatedAudioPlayer = enhanceAudioPlayer($("generated-audio"), "output");
function clearVoiceAudio() {
  voiceAudioDataUrl = "";
  if (voiceAudioObjectUrl) URL.revokeObjectURL(voiceAudioObjectUrl);
  voiceAudioObjectUrl = "";
  voiceAudioPreview.removeAttribute("src");
  voiceAudioPreview.classList.add("hidden");
  if (voiceAudioPlayer) voiceAudioPlayer.hidden = true;
  $("voice-audio-remove").classList.add("hidden");
  voiceAudioInput.value = "";
  $("voice-audio-status").textContent = document.documentElement.lang === "en" ? "No voice sample selected." : "Nenhuma amostra de voz selecionada.";
}
async function getVoiceAudioDuration(file) {
  const url = URL.createObjectURL(file);
  const audio = new Audio();
  audio.preload = "metadata";
  try {
    return await new Promise((resolve, reject) => {
      audio.onloadedmetadata = () => resolve(audio.duration);
      audio.onerror = () => reject(new Error(document.documentElement.lang === "en" ? "Could not read the audio duration. Use a valid audio file." : "Não foi possível ler a duração do áudio. Use um arquivo de áudio válido."));
      audio.src = url;
    });
  } finally {
    audio.removeAttribute("src");
    audio.load();
    URL.revokeObjectURL(url);
  }
}
const VOICE_AUDIO_TARGET_SAMPLE_RATE = 16000;
const MAX_VOICE_INPUT_BYTES = 12 * 1024 * 1024;
const MAX_VOICE_DURATION_SECONDS = 60;
async function normalizeVoiceAudioToWav(file) {
  const duration = await getVoiceAudioDuration(file);
  if (!Number.isFinite(duration) || duration < 10) {
    throw new Error(document.documentElement.lang === "en" ? "Voice samples must be at least 10 seconds long." : "As amostras de voz devem ter pelo menos 10 segundos.");
  }
  if (duration > MAX_VOICE_DURATION_SECONDS) {
    throw new Error(document.documentElement.lang === "en" ? "Voice samples must be 60 seconds or shorter." : "As amostras de voz devem ter no máximo 60 segundos.");
  }
  const AudioContextType = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextType) throw new Error(document.documentElement.lang === "en" ? "Audio conversion is not supported in this browser. Try another browser." : "Este navegador não oferece suporte à conversão de áudio. Tente outro navegador.");
  const audioContext = new AudioContextType();
  let decoded;
  try {
    decoded = await audioContext.decodeAudioData(await file.arrayBuffer());
  } finally {
    try { await audioContext.close(); } catch {}
  }
  if (!Number.isFinite(decoded.duration) || decoded.duration < 10 || decoded.duration > MAX_VOICE_DURATION_SECONDS) {
    throw new Error(document.documentElement.lang === "en" ? "Voice samples must be between 10 and 60 seconds." : "As amostras de voz devem ter entre 10 e 60 segundos.");
  }
  const targetFrames = Math.ceil(decoded.length * VOICE_AUDIO_TARGET_SAMPLE_RATE / decoded.sampleRate);
  const dataBytes = targetFrames * 2;
  if (!targetFrames || dataBytes + 44 > MAX_VOICE_AUDIO_BYTES) {
    throw new Error(document.documentElement.lang === "en" ? "Converted audio exceeds the 3 MiB upload limit." : "O áudio convertido excede o limite de 3 MiB.");
  }
  const wav = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(wav);
  const writeAscii = (offset, value) => { for (let i = 0; i < value.length; i += 1) view.setUint8(offset + i, value.charCodeAt(i)); };
  writeAscii(0, "RIFF"); view.setUint32(4, 36 + dataBytes, true); writeAscii(8, "WAVE");
  writeAscii(12, "fmt "); view.setUint32(16, 16, true); view.setUint16(20, 1, true);
  view.setUint16(22, 1, true); view.setUint32(24, VOICE_AUDIO_TARGET_SAMPLE_RATE, true);
  view.setUint32(28, VOICE_AUDIO_TARGET_SAMPLE_RATE * 2, true); view.setUint16(32, 2, true);
  view.setUint16(34, 16, true); writeAscii(36, "data"); view.setUint32(40, dataBytes, true);
  const channels = Array.from({ length: decoded.numberOfChannels }, (_, index) => decoded.getChannelData(index));
  const ratio = decoded.sampleRate / VOICE_AUDIO_TARGET_SAMPLE_RATE;
  for (let frame = 0; frame < targetFrames; frame += 1) {
    const position = frame * ratio;
    const left = Math.min(decoded.length - 1, Math.floor(position));
    const right = Math.min(decoded.length - 1, left + 1);
    const fraction = position - left;
    let sample = 0;
    for (const channel of channels) sample += channel[left] + (channel[right] - channel[left]) * fraction;
    sample /= channels.length;
    sample = Math.max(-1, Math.min(1, sample));
    view.setInt16(44 + frame * 2, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
  }
  return new Blob([wav], { type: "audio/wav" });
}
async function readVoiceAudio(file) {
  if (!file) return;
  const mimeType = typeof file.type === "string" ? file.type.split(";")[0].trim().toLowerCase() : "";
  if (!SUPPORTED_VOICE_AUDIO_TYPES.has(mimeType)) {
    throw new Error(document.documentElement.lang === "en" ? "Choose a supported audio file." : "Escolha um formato de áudio compatível.");
  }
  if (file.size > MAX_VOICE_INPUT_BYTES) {
    throw new Error(document.documentElement.lang === "en" ? "Original audio files must be 12 MiB or smaller." : "O áudio original deve ter no máximo 12 MiB.");
  }
  const normalizedBlob = await normalizeVoiceAudioToWav(file);
  const dataUrl = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => typeof reader.result === "string" ? resolve(reader.result) : reject(new Error(document.documentElement.lang === "en" ? "Could not read the converted audio." : "Não foi possível ler o áudio convertido."));
    reader.onerror = () => reject(new Error(document.documentElement.lang === "en" ? "Could not read the converted audio." : "Não foi possível ler o áudio convertido."));
    reader.readAsDataURL(normalizedBlob);
  });
  const match = /^data:audio\/wav;base64,([A-Za-z0-9+/]+={0,2})$/i.exec(dataUrl);
  if (!match || normalizedBlob.size > MAX_VOICE_AUDIO_BYTES) {
    throw new Error(document.documentElement.lang === "en" ? "Could not prepare a valid WAV sample under 3 MiB." : "Não foi possível preparar uma amostra WAV válida com menos de 3 MiB.");
  }
  voiceAudioDataUrl = "data:audio/wav;base64," + match[1];
  if (voiceAudioObjectUrl) URL.revokeObjectURL(voiceAudioObjectUrl);
  voiceAudioObjectUrl = URL.createObjectURL(normalizedBlob);
  voiceAudioPreview.src = voiceAudioObjectUrl;
  voiceAudioPreview.classList.remove("hidden");
  if (voiceAudioPlayer) voiceAudioPlayer.hidden = false;
  $("voice-audio-status").textContent = document.documentElement.lang === "en" ? "Voice sample converted to WAV and ready." : "Amostra convertida para WAV e pronta.";
  $("voice-audio-remove").classList.remove("hidden");
}
voiceAudioInput.addEventListener("change", async () => {
  const file = voiceAudioInput.files?.[0];
  if (!file) return;
  try { await readVoiceAudio(file); }
  catch (error) { clearVoiceAudio(); $("voice-audio-status").textContent = error.message; }
});
const MIN_VOICE_RECORDING_SECONDS = 10;
const MAX_VOICE_RECORDING_SECONDS = 60;
const voiceRecordTimer = $("voice-record-timer");
let voiceRecordingInterval = null;
let voiceRecordingTimeout = null;
function formatVoiceRecordingTime(seconds) {
  const safeSeconds = Math.max(0, Math.min(MAX_VOICE_RECORDING_SECONDS, Math.floor(seconds)));
  return String(Math.floor(safeSeconds / 60)).padStart(2, "0") + ":" + String(safeSeconds % 60).padStart(2, "0");
}
function updateVoiceRecordingTimer() {
  const elapsed = voiceRecordingStartedAt ? (Date.now() - voiceRecordingStartedAt) / 1000 : 0;
  voiceRecordTimer.textContent = formatVoiceRecordingTime(elapsed) + " / " + formatVoiceRecordingTime(MAX_VOICE_RECORDING_SECONDS);
  $("voice-record-stop").disabled = elapsed < MIN_VOICE_RECORDING_SECONDS;
  if (elapsed >= MAX_VOICE_RECORDING_SECONDS && voiceRecorder?.state === "recording") voiceRecorder.stop();
}
function stopVoiceRecordingTimer() {
  if (voiceRecordingInterval !== null) window.clearInterval(voiceRecordingInterval);
  if (voiceRecordingTimeout !== null) window.clearTimeout(voiceRecordingTimeout);
  voiceRecordingInterval = null;
  voiceRecordingTimeout = null;
  voiceRecordingStartedAt = 0;
  voiceRecordTimer.textContent = "00:00 / " + formatVoiceRecordingTime(MAX_VOICE_RECORDING_SECONDS);
}
$("voice-record-start").addEventListener("click", async () => {
  if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
    $("voice-audio-status").textContent = document.documentElement.lang === "en" ? "Recording is not supported here; choose an audio file instead." : "A gravação não é compatível com este navegador; escolha um arquivo de áudio.";
    return;
  }
  try {
    voiceRecorderStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    voiceRecorderChunks = [];
    voiceRecorder = new MediaRecorder(voiceRecorderStream, { audioBitsPerSecond: 64000 });
    voiceRecorder.addEventListener("dataavailable", (event) => { if (event.data?.size) voiceRecorderChunks.push(event.data); });
    voiceRecorder.addEventListener("stop", async () => {
      const recordedDuration = Math.min(MAX_VOICE_RECORDING_SECONDS, Math.max(0, (Date.now() - voiceRecordingStartedAt) / 1000));
      stopVoiceRecordingTimer();
      const recorder = voiceRecorder;
      const blob = new Blob(voiceRecorderChunks, { type: recorder?.mimeType || "audio/webm" });
      voiceRecorderStream?.getTracks().forEach((track) => track.stop());
      voiceRecorderStream = null;
      voiceRecorder = null;
      $("voice-record-start").disabled = false;
      $("voice-record-stop").disabled = true;
      try {
        if (recordedDuration < 10) throw new Error(document.documentElement.lang === "en" ? "Recording must be at least 10 seconds. Record again for longer." : "A gravação deve ter pelo menos 10 segundos. Grave novamente por mais tempo.");
        if (blob.size > MAX_VOICE_INPUT_BYTES) throw new Error(document.documentElement.lang === "en" ? "Recording exceeds 12 MiB. Record a shorter sample." : "A gravação excede 12 MiB. Grave uma amostra mais curta.");
        const mimeType = (blob.type || "audio/webm").split(";")[0];
        const file = new File([blob], "voice-reference." + (mimeType.includes("mp4") ? "m4a" : "webm"), { type: mimeType });
        voiceAudioInput.value = "";
        await readVoiceAudio(file);
      } catch (error) { clearVoiceAudio(); $("voice-audio-status").textContent = error.message; }
    }, { once: true });
    voiceRecordingStartedAt = Date.now();
    voiceRecorder.start();
    updateVoiceRecordingTimer();
    voiceRecordingInterval = window.setInterval(updateVoiceRecordingTimer, 100);
    voiceRecordingTimeout = window.setTimeout(() => { if (voiceRecorder?.state === "recording") voiceRecorder.stop(); }, MAX_VOICE_RECORDING_SECONDS * 1000);
    $("voice-record-start").disabled = true;
    $("voice-record-stop").disabled = true;
    $("voice-audio-status").textContent = document.documentElement.lang === "en" ? "Recording… stop is available after 10 seconds; maximum 60 seconds." : "Gravando… parar fica disponível após 10 segundos; máximo de 60 segundos.";
  } catch {
    stopVoiceRecordingTimer();
    voiceRecorderStream?.getTracks().forEach((track) => track.stop());
    voiceRecorderStream = null;
    $("voice-record-start").disabled = false;
    $("voice-record-stop").disabled = true;
    $("voice-audio-status").textContent = document.documentElement.lang === "en" ? "Microphone access was denied or unavailable." : "O microfone não está disponível ou o acesso foi negado.";
  }
});
$("voice-record-stop").addEventListener("click", () => {
  const elapsed = voiceRecordingStartedAt ? (Date.now() - voiceRecordingStartedAt) / 1000 : 0;
  if (voiceRecorder?.state === "recording" && elapsed >= MIN_VOICE_RECORDING_SECONDS) voiceRecorder.stop();
});
const MAX_REFERENCE_FILE_BYTES = 12 * 1024 * 1024;
const MAX_REFERENCE_DATA_BYTES = 3 * 1024 * 1024;
const referenceImageInput = $("reference-image");
const referenceCameraInput = $("reference-image-camera");
const referenceGalleryInput = $("reference-image-gallery");
const referenceCameraButton = $("reference-image-camera-button");
const referenceGalleryButton = $("reference-image-gallery-button");
const referenceImagePreview = $("reference-image-preview");
const referenceImageClear = $("reference-image-clear");
const referenceImageStatus = $("reference-image-status");
const referenceDropzone = $("reference-image-dropzone");
const referenceBrowseButton = $("reference-image-browse");
const referenceFileInputs = [referenceImageInput, referenceCameraInput, referenceGalleryInput];
let referenceImageDataUrl = "";
let referenceImageSelectionVersion = 0;

function readBlobAsDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => typeof reader.result === "string" ? resolve(reader.result) : reject(new Error(languageText("reference_image_read_error")));
    reader.onerror = () => reject(new Error(languageText("reference_image_read_error")));
    reader.readAsDataURL(blob);
  });
}

async function loadSelectedImage(file) {
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(file);
      return { image: bitmap, cleanup: () => bitmap.close?.() };
    } catch {
      // Fall back to the browser Image decoder for other supported formats.
    }
  }
  const objectUrl = URL.createObjectURL(file);
  try {
    const image = await new Promise((resolve, reject) => {
      const element = new Image();
      element.onload = () => resolve(element);
      element.onerror = () => reject(new Error(languageText("reference_image_unsupported")));
      element.src = objectUrl;
    });
    return { image, cleanup: () => URL.revokeObjectURL(objectUrl) };
  } catch (error) {
    URL.revokeObjectURL(objectUrl);
    throw error;
  }
}

async function normalizeImageForInference(file) {
  if (!file || (file.type && !file.type.startsWith("image/"))) throw new Error(languageText("reference_image_type"));
  if (file.size > MAX_REFERENCE_FILE_BYTES) throw new Error(languageText("reference_image_too_large"));
  const { image, cleanup } = await loadSelectedImage(file);
  try {
    const sourceWidth = image.naturalWidth || image.width;
    const sourceHeight = image.naturalHeight || image.height;
    if (!sourceWidth || !sourceHeight) throw new Error(languageText("reference_image_unsupported"));
    const initialScale = Math.min(1, 2048 / Math.max(sourceWidth, sourceHeight));
    let width = Math.max(1, Math.round(sourceWidth * initialScale));
    let height = Math.max(1, Math.round(sourceHeight * initialScale));
    let quality = 0.9;
    let blob = null;
    const canvas = document.createElement("canvas");
    for (let attempt = 0; attempt < 12; attempt += 1) {
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext("2d", { alpha: false });
      if (!context) throw new Error(languageText("reference_image_unsupported"));
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, width, height);
      context.drawImage(image, 0, 0, width, height);
      blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
      if (!blob) throw new Error(languageText("reference_image_unsupported"));
      if (blob.size <= MAX_REFERENCE_DATA_BYTES) break;
      if (quality > 0.61) quality = Math.max(0.6, quality - 0.1);
      else if (Math.max(width, height) > 640) {
        width = Math.max(1, Math.round(width * 0.8));
        height = Math.max(1, Math.round(height * 0.8));
        quality = 0.82;
      } else throw new Error(languageText("reference_image_too_large"));
    }
    if (!blob || blob.size > MAX_REFERENCE_DATA_BYTES) throw new Error(languageText("reference_image_too_large"));
    return await readBlobAsDataUrl(blob);
  } finally {
    cleanup();
  }
}

function referenceUploadText(key) {
  if (modelSelect.value === IMAGE_TO_JSON_MODEL) {
    if (key === "reference_image_status") return languageText("image_to_json_image_status");
    if (key === "reference_image_added") return languageText("image_to_json_image_added");
  }
  return languageText(key);
}

function clearSelectedReferenceImage() {
  referenceImageSelectionVersion += 1;
  referenceImageDataUrl = "";
  for (const input of referenceFileInputs) input.value = "";
  referenceImagePreview.removeAttribute("src");
  referenceImagePreview.classList.add("hidden");
  referenceImageClear.classList.add("hidden");
  referenceDropzone.classList.remove("has-image", "is-dragging");
  referenceImageStatus.textContent = referenceUploadText("reference_image_status");
  $("reference-image-error").textContent = "";
}

async function processReferenceImage(file) {
  const version = ++referenceImageSelectionVersion;
  referenceImageDataUrl = "";
  referenceImagePreview.removeAttribute("src");
  referenceImagePreview.classList.add("hidden");
  referenceImageClear.classList.add("hidden");
  referenceDropzone.classList.remove("has-image");
  $("reference-image-error").textContent = "";
  if (!file) {
    referenceImageStatus.textContent = referenceUploadText("reference_image_status");
    return;
  }
  referenceImageStatus.textContent = referenceUploadText("reference_image_processing");
  try {
    const normalizedDataUrl = await normalizeImageForInference(file);
    if (version !== referenceImageSelectionVersion) return;
    referenceImageDataUrl = normalizedDataUrl;
    referenceImagePreview.src = normalizedDataUrl;
    referenceImagePreview.classList.remove("hidden");
    referenceImageClear.classList.remove("hidden");
    referenceDropzone.classList.add("has-image");
    referenceImageStatus.textContent = referenceUploadText("reference_image_added");
  } catch (error) {
    if (version !== referenceImageSelectionVersion) return;
    for (const input of referenceFileInputs) input.value = "";
    referenceImageStatus.textContent = referenceUploadText("reference_image_status");
    $("reference-image-error").textContent = error?.message || languageText("reference_image_read_error");
  }
}

for (const input of referenceFileInputs) {
  input.addEventListener("change", () => {
    const file = input.files?.[0];
    // Reset immediately so the same photo can be selected again after a failed attempt.
    input.value = "";
    void processReferenceImage(file);
  });
}
referenceDropzone.addEventListener("click", (event) => {
  // A programmatic file-input click bubbles back to the dropzone; do not trigger it again.
  if (event.target.closest("button") || referenceFileInputs.includes(event.target)) return;
  referenceImageInput.click();
});
referenceBrowseButton.addEventListener("click", (event) => {
  event.stopPropagation();
  referenceImageInput.click();
});
referenceCameraButton.addEventListener("click", (event) => {
  event.stopPropagation();
  referenceCameraInput.click();
});
referenceGalleryButton.addEventListener("click", (event) => {
  event.stopPropagation();
  referenceGalleryInput.click();
});
referenceDropzone.addEventListener("keydown", (event) => {
  if ((event.key === "Enter" || event.key === " ") && !event.target.closest("button")) {
    event.preventDefault();
    referenceImageInput.click();
  }
});
for (const eventName of ["dragenter", "dragover"]) {
  referenceDropzone.addEventListener(eventName, (event) => {
    event.preventDefault();
    event.stopPropagation();
    referenceDropzone.classList.add("is-dragging");
  });
}
for (const eventName of ["dragleave", "dragend"]) {
  referenceDropzone.addEventListener(eventName, (event) => {
    event.preventDefault();
    event.stopPropagation();
    if (!referenceDropzone.contains(event.relatedTarget)) referenceDropzone.classList.remove("is-dragging");
  });
}
referenceDropzone.addEventListener("drop", (event) => {
  event.preventDefault();
  event.stopPropagation();
  referenceDropzone.classList.remove("is-dragging");
  const file = [...(event.dataTransfer?.files || [])].find((item) => item.type.startsWith("image/"));
  if (file) {
    void processReferenceImage(file);
  } else {
    $("reference-image-error").textContent = languageText("reference_image_type");
  }
});
referenceImageClear.addEventListener("click", clearSelectedReferenceImage);
promptInput.addEventListener("input", () => $("char-count").textContent = promptInput.value.length + " / 1500");
promptInput.addEventListener("input", () => $("char-count").textContent = promptInput.value.length + " / 1500");

function appendQwenChatMessage(role, text, pending = false) {
  const thread = $("qwen-chat-thread");
  const message = document.createElement("article");
  message.className = "qwen-chat-message " + (role === "user" ? "from-user" : "from-assistant") + (pending ? " is-pending" : "");
  message.dataset.role = role;
  const label = document.createElement("span");
  label.className = "qwen-message-label";
  label.textContent = languageText(role === "user" ? "qwen_user_label" : "qwen_assistant_label");
  const content = document.createElement("p");
  content.className = "qwen-message-content";
  content.textContent = text;
  message.append(label, content);
  thread.appendChild(message);
  thread.classList.remove("hidden");
  thread.scrollTop = thread.scrollHeight;
  return message;
}

$("generator-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!currentUser) {
    updateStudioAccess(null);
    $("studio-auth-error").textContent = languageText("auth_required_error");
    return;
  }
  const isImageToJsonRequest = modelSelect.value === IMAGE_TO_JSON_MODEL;
  const prompt = isImageToJsonRequest ? languageText("image_to_json_history_prompt") : promptInput.value.trim();
  if (!isImageToJsonRequest && !promptInput.value.trim()) return;
  const dimensions = { square: [768,768], landscape: [1024,768], portrait: [768,1024] }[$("aspect").value];
  const button = $("generate");
  const isQwenRequest = modelSelect.value === QWEN_MODEL;
  const isVoiceRequest = modelSelect.value === VOICE_CLONE_MODEL;
  if (isVoiceRequest && !voiceAudioDataUrl) { $("voice-audio-status").textContent = document.documentElement.lang === "en" ? "Upload or record a voice sample first." : "Envie ou grave uma amostra de voz antes de gerar."; return; }
  const qwenThread = $("qwen-chat-thread");
  const qwenHistory = isQwenRequest
    ? [...qwenThread.querySelectorAll(".qwen-chat-message")]
        .filter((message) => !message.classList.contains("is-pending"))
        .slice(-4)
        .map((message) => ({
          role: message.dataset.role,
          text: (message.querySelector(".qwen-message-content")?.textContent || "").slice(0, 900)
        }))
    : [];
  const contextBudget = Math.max(0, 1450 - prompt.length);
  const contextText = qwenHistory.map((message) => (message.role === "user" ? "User: " : "Assistant: ") + message.text).join("\n");
  const requestPrompt = isImageToJsonRequest ? "" : isQwenRequest && qwenHistory.length && contextBudget > 0
    ? (contextText.slice(-contextBudget) + "\nUser: " + prompt).slice(-1500)
    : prompt;
  let qwenPendingMessage = null;
  button.disabled = true;
  button.querySelector("span").textContent = languageText("generating");
  $("empty-result").classList.add("hidden");
  $("generated-image").classList.add("hidden");
  $("generated-video").classList.add("hidden");
  $("generated-audio").classList.add("hidden");
  $("generated-text").classList.add("hidden");
  $("copy-json").classList.add("hidden");
  $("download-json").classList.add("hidden");
  if (isQwenRequest) {
    qwenThread.classList.remove("hidden");
    qwenThread.appendChild((() => {
      const message = document.createElement("article");
      message.className = "qwen-chat-message from-user";
      message.dataset.role = "user";
      const label = document.createElement("span");
      label.className = "qwen-message-label";
      label.textContent = languageText("qwen_user_label");
      const content = document.createElement("p");
      content.className = "qwen-message-content";
      content.textContent = prompt;
      message.append(label, content);
      return message;
    })());
    qwenPendingMessage = appendQwenChatMessage("assistant", languageText("qwen_thinking"), true);
    qwenThread.scrollTop = qwenThread.scrollHeight;
    $("loading-result").classList.add("hidden");
  } else {
    $("loading-result").classList.remove("hidden");
  }
  $("result-status").className = "result-status";
  $("result-status").textContent = languageText("validating");
  const requestController = new AbortController();
  // Qwen runs on CPU and has its own server-side budget; this is a final UI
  // safeguard for transport failures that would otherwise leave "Thinking…" visible.
  const requestTimeoutMs = 285_000;
  const requestTimeoutId = window.setTimeout(() => requestController.abort(), requestTimeoutMs);
  try {
    const headers = { "Content-Type": "application/json", Authorization: "Bearer " + await currentUser.getIdToken() };
    const isQwythos = modelSelect.value === QWYTHOS_MODEL;
    const referenceImage = (isQwythos || isImageToJsonRequest) ? referenceImageDataUrl : null;
    const voiceAudio = isVoiceRequest ? voiceAudioDataUrl : null;
    if ((isQwythos || isImageToJsonRequest) && !referenceImage) throw new Error(isImageToJsonRequest ? languageText("image_to_json_required") : languageText("reference_image_required"));
    $("loading-message").textContent = isImageToJsonRequest ? languageText("image_to_json_uploading") : isQwythos ? languageText("reference_image_uploading") : languageText("loading_desc");
    const response = await fetch("/api/generate", {
      method: "POST",
      headers,
      body: JSON.stringify({ prompt: requestPrompt, model: modelSelect.value, width: dimensions[0], height: dimensions[1], steps: Number($("quality").value), language: document.documentElement.lang, ...(referenceImage ? { referenceImage } : {}), ...(voiceAudio ? { voiceAudio } : {}) }),
      signal: requestController.signal
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || languageText("generation_http_error") + " (" + response.status + ").");
    if (data.type === "json") {
      const rawAnswer = typeof data.text === "string" ? data.text.trim() : "";
      let answer;
      try { answer = JSON.stringify(JSON.parse(rawAnswer), null, 2); }
      catch { throw new Error(languageText("image_to_json_invalid_json")); }
      resultType = "text"; imageUrl = ""; videoUrl = "";
      $("loading-result").classList.add("hidden");
      $("empty-result").classList.add("hidden");
      $("generated-image").classList.add("hidden");
      $("generated-video").classList.add("hidden");
      $("generated-audio").classList.add("hidden");
      $("generated-text").textContent = answer;
      $("generated-text").classList.remove("hidden");
      $("download").classList.add("hidden");
      $("copy-json").classList.remove("hidden");
      $("download-json").classList.remove("hidden");
      $("result-status").textContent = languageText("image_to_json_ready");
      $("result-status").className = "result-status status-success";
      void saveHistoryEntry("text", prompt, IMAGE_TO_JSON_MODEL, { outputText: answer });
      return;
    }
    if (data.type === "text") {
      const answer = typeof data.text === "string" ? data.text.trim() : "";
      if (!answer) throw new Error(languageText("provider_image_missing"));
      resultType = "text"; imageUrl = ""; videoUrl = "";
      $("loading-result").classList.add("hidden");
      $("empty-result").classList.add("hidden");
      $("generated-image").classList.add("hidden");
      $("generated-video").classList.add("hidden");
      if (isQwenRequest && qwenPendingMessage) {
        qwenPendingMessage.querySelector(".qwen-message-content").textContent = answer;
        qwenPendingMessage.classList.remove("is-pending");
        $("qwen-chat-thread").classList.remove("hidden");
        $("generated-text").classList.add("hidden");
      } else {
        $("generated-text").textContent = answer;
        $("generated-text").classList.remove("hidden");
      }
      $("download").classList.add("hidden");
      $("result-status").textContent = document.documentElement.lang === "en" ? "Qwen response ready." : "Resposta do Qwen pronta.";
      $("result-status").className = "result-status status-success";
      void saveHistoryEntry("text", prompt, modelSelect.value, { outputText: answer, messages: collectQwenMessages() });
      return;
    }
    if (data.type === "audio") {
      const audioUrl = typeof data.audioUrl === "string" ? data.audioUrl : "";
      if (!audioUrl) throw new Error(document.documentElement.lang === "en" ? "The Space did not return generated audio." : "O Space não retornou o áudio gerado.");
      resultType = "audio"; imageUrl = ""; videoUrl = "";
      const audio = $("generated-audio");
      audio.onloadedmetadata = () => {
        $("loading-result").classList.add("hidden"); $("empty-result").classList.add("hidden");
        audio.classList.remove("hidden"); $("download").disabled = false; $("download").classList.remove("hidden");
        $("result-status").textContent = document.documentElement.lang === "en" ? "Voice audio ready." : "Áudio de voz pronto.";
        $("result-status").className = "result-status status-success";
        void saveHistoryEntry("audio", prompt, modelSelect.value, { mediaUrl: audioUrl });
      };
      audio.onerror = () => {
        $("loading-result").classList.add("hidden"); $("empty-result").classList.remove("hidden");
        $("result-status").textContent = document.documentElement.lang === "en" ? "Could not load the temporary audio file." : "Não foi possível carregar o áudio temporário.";
        $("result-status").className = "result-status status-error";
      };
      audio.src = audioUrl; audio.load();
      return;
    }
    if (data.type === "video") {
      videoUrl = typeof data.videoUrl === "string" ? data.videoUrl : "";
      if (!videoUrl) throw new Error(document.documentElement.lang === "en" ? "The Space did not return a video URL." : "O Space não retornou a URL de um vídeo.");
      resultType = "video"; imageUrl = "";
      const video = $("generated-video");
      video.onloadeddata = () => {
        $("loading-result").classList.add("hidden"); $("empty-result").classList.add("hidden");
        video.classList.remove("hidden"); $("download").disabled = false;
        $("result-status").textContent = document.documentElement.lang === "en" ? "Video ready." : "Vídeo pronto.";
        $("result-status").className = "result-status status-success";
      };
      video.onerror = () => {
        $("loading-result").classList.add("hidden"); $("empty-result").classList.remove("hidden");
        $("result-status").textContent = document.documentElement.lang === "en" ? "The temporary video could not be loaded." : "Não foi possível carregar o vídeo temporário.";
        $("result-status").className = "result-status status-error";
      };
      video.src = videoUrl; video.load();
      void saveHistoryEntry("video", prompt, modelSelect.value, { mediaUrl: videoUrl });
      return;
    }
    imageUrl = data.imageUrl || "";
    resultType = "image"; videoUrl = "";
    if (!imageUrl) throw new Error(languageText("provider_image_missing"));
    const img = $("generated-image");
    img.onload = () => { $("loading-result").classList.add("hidden"); img.classList.remove("hidden"); $("download").disabled = false; $("download").classList.remove("hidden"); $("empty-result").classList.add("hidden"); $("result-status").textContent = languageText("image_ready"); $("result-status").className = "result-status status-success"; };
    img.onerror = () => { $("loading-result").classList.add("hidden"); $("empty-result").classList.remove("hidden"); $("result-status").textContent = languageText("image_load_error"); $("result-status").className = "result-status status-error"; };
    img.src = imageUrl;
    void saveHistoryEntry("image", prompt, modelSelect.value, { mediaUrl: imageUrl });
  } catch (error) {
    $("loading-result").classList.add("hidden");
    const errorMessage = error?.name === "AbortError"
      ? languageText(isQwenRequest ? "qwen_timeout" : "request_timeout")
      : (error?.message || languageText("generation_error"));
    if (isQwenRequest && qwenPendingMessage) {
      qwenPendingMessage.querySelector(".qwen-message-content").textContent = errorMessage;
      qwenPendingMessage.classList.remove("is-pending");
      qwenPendingMessage.classList.add("has-error");
      $("qwen-chat-thread").classList.remove("hidden");
      $("empty-result").classList.add("hidden");
    } else {
      $("empty-result").classList.remove("hidden");
    }
    $("result-status").textContent = errorMessage;
    $("result-status").className = "result-status status-error";
  } finally {
    window.clearTimeout(requestTimeoutId);
    button.disabled = false;
    button.querySelector("span").textContent = modelButtonLabel(modelSelect.value);
  }
});
$("copy-json").addEventListener("click", async () => {
  const content = $("generated-text").textContent || "";
  if (!content) return;
  try {
    await navigator.clipboard.writeText(content);
    $("result-status").textContent = languageText("image_to_json_copied");
    $("result-status").className = "result-status status-success";
  } catch {
    $("result-status").textContent = languageText("image_to_json_copy_error");
    $("result-status").className = "result-status status-error";
  }
});
$("download-json").addEventListener("click", () => {
  const content = $("generated-text").textContent || "";
  if (!content) return;
  const blob = new Blob([content + "\n"], { type: "application/json;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "erikraft-image-prompt.json";
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  $("result-status").textContent = languageText("image_to_json_downloaded");
  $("result-status").className = "result-status status-success";
});

$("download").addEventListener("click", async () => {
  const mediaUrl = resultType === "video" ? videoUrl : resultType === "audio" ? $("generated-audio").src : imageUrl;
  if (!mediaUrl || resultType === "text") return;
  try {
    const response = await fetch(mediaUrl);
    if (!response.ok) throw new Error("Download failed.");
    const blob = await response.blob();
    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = objectUrl;
    link.download = resultType === "video" ? "erikraft-ai-video.mp4" : resultType === "audio" ? "erikraft-ai-voice.wav" : "erikraft-ai-image.png";
    link.click();
    setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
  } catch (error) {
    console.error("Download failed:", error);
    window.open(mediaUrl, "_blank", "noopener,noreferrer");
  }
});


// Language selector: remember the choice and fall back to the browser language.
const translations = {
  "pt-BR": {
    language_label:"Idioma",
    mcp_title:"Servidores MCP personalizados",mcp_intro:"Conecte ferramentas MCP à conversa com o Qwen. Os servidores são salvos somente na sua conta.",mcp_add:"Adicionar servidor",mcp_name_label:"Nome",mcp_name_placeholder:"Ferramenta personalizada",mcp_description_label:"Descrição (opcional)",mcp_description_placeholder:"Explique em poucas palavras o que ele faz",mcp_connection_label:"Conexão",mcp_connection_url:"URL do servidor",mcp_connection_tunnel:"Endpoint de túnel HTTPS já ativo",mcp_tunnel_note:"O túnel precisa estar ativo e exposto publicamente; o site não cria nem gerencia túneis.",mcp_url_label:"URL do servidor",mcp_auth_label:"Autenticação",mcp_auth_oauth:"OAuth (token de acesso)",mcp_auth_none:"Sem autenticação",mcp_auth_mixed:"OAuth ou sem autenticação",mcp_token_label:"Token de acesso OAuth",mcp_token_placeholder:"Cole o token de acesso",mcp_token_note:"O token é criptografado no MongoDB Atlas e nunca é devolvido ao navegador. Esta versão aceita tokens OAuth já obtidos; o fluxo automático de autorização OAuth ainda não está implementado.",mcp_trust:"Entendo os riscos e confio neste servidor MCP.",mcp_write_tools:"Permitir ferramentas que criam, editam ou excluem dados externos.",mcp_read_only:"Somente ferramentas marcadas pelo servidor como somente leitura ficam disponíveis por padrão.",mcp_write_enabled:"Ferramentas de escrita habilitadas",mcp_read_only_enabled:"Somente leitura por padrão",mcp_warning:"Servidores MCP podem receber dados enviados ao modelo e executar ações em serviços conectados. Conecte apenas servidores confiáveis.",mcp_save:"Conectar e salvar",mcp_cancel:"Cancelar",mcp_empty:"Nenhum servidor MCP conectado ainda.",mcp_connecting:"Validando o endpoint e descobrindo ferramentas…",mcp_connected:"Servidor MCP conectado e ferramentas descobertas.",mcp_load_error:"Não foi possível carregar os servidores MCP.",mcp_name_required:"Informe um nome para o servidor.",mcp_url_required:"Informe a URL HTTPS do servidor.",mcp_trust_required:"Confirme que você confia neste servidor MCP.",mcp_delete:"Remover",mcp_delete_confirm:"Remover este servidor MCP da sua conta?",mcp_deleted:"Servidor MCP removido.",mcp_auth_required:"Entre na conta para gerenciar servidores MCP.",
    account_visitor:"Visitante",account_connected:"Conectado",sign_in:"Entrar",sign_out:"Sair",
    aspect_square:"Quadrada · 1:1",aspect_landscape:"Paisagem · 4:3",aspect_portrait:"Retrato · 3:4",
    quality_standard:"Padrão · 20 passos",quality_detailed:"Detalhada · 28 passos",
    voice_audio_label:"Áudio de referência da voz",voice_upload_label:"Enviar arquivo de áudio",voice_record_start:"Iniciar gravação",voice_record_stop:"Parar gravação",voice_record_timer_label:"Duração da gravação",voice_audio_remove:"Remover áudio enviado",voice_initial_status:"Envie um arquivo ou grave uma amostra de voz.",voice_sample_note:"Use uma amostra nítida de 10 a 60 segundos e com pouco ruído de fundo. O áudio é convertido para WAV mono de 16 kHz antes do envio. O idioma é detectado pelo áudio de referência, não pelo idioma do site. Clone somente a sua voz ou uma voz cujo uso você tenha autorização.",
    generated_image_alt:"Imagem gerada por IA",footer_aria_label:"Rodapé do ErikrafT AI",modal_close_label:"Fechar",huggingface_logo_alt:"Logo do Hugging Face",
    model_selector_kicker:"ROTEADOR DE MODELOS",model_search_label:"Pesquisar modelos e tarefas",model_search_placeholder:"Pesquisar: gerar texto, chatbot, imagem, vídeo, áudio…",model_filter_label:"Filtrar por tarefa",filter_all:"Todas as tarefas",filter_image:"Gerar imagens",filter_video:"Gerar vídeos",filter_text:"Gerar texto",filter_chatbot:"Chatbot / conversa",filter_audio:"Áudio / voz",model_filter_empty:"Nenhum modelo corresponde à pesquisa.",model_filter_count:"modelos encontrados",
    nav_studio:"Modelos",nav_how:"Como funciona",nav_donate:"Doar",nav_source:"Código-fonte ↗",footer_privacy:"Privacidade",footer_terms:"Termos de Uso",bitcoin_qr_primary_label:"QR code Bitcoin para a conta principal",bitcoin_qr_email_label:"QR code Bitcoin para a conta de e-mail",hero_eyebrow:"HUB DE MODELOS DE IA · CÓDIGO ABERTO",hero_title:"Tenha seu próprio J.A.R.V.I.S.",hero_title_emphasis:"Seu assistente pessoal de IA, do seu jeito.",hero_lead:"Explore fluxos de imagem, vídeo e texto em um único hub de código aberto. Escolha um modelo e a interface se adapta à tarefa, conforme a disponibilidade do backend.",meta_prompt:"Prompt personalizado",meta_login:"Conta gratuita",meta_limits:"Limites contra abuso",studio_eyebrow:"UM HUB · VÁRIOS MODELOS",studio_title:"Hub de modelos",studio_title_accent:".",studio_intro:"Escolha um modelo disponível. Os campos, as instruções e a área de resultado mudam de acordo com a tarefa selecionada.",prompt_label:"Seu prompt",prompt_placeholder:"Ex.: Uma estação de trem futurista no meio de uma floresta, luz azul cinematográfica, neblina suave, composição detalhada...",prompt_help:"Descreva o assunto, o ambiente, a luz e o estilo.",model_label:"Modelo e tarefa",model_help:"O FLUX transforma texto em imagem. Para usar uma imagem de referência, selecione Qwythos; os campos mudam conforme o modelo escolhido.",qwythos_help:"Envie uma imagem e descreva as mudanças. O Qwythos interpreta a imagem e o FLUX edita a própria imagem de referência com baixa intensidade para ajudar a preservar rostos, aparência e composição. Mudanças grandes ainda podem alterar detalhes.",qwythos_runtime_notice:"O Qwythos interpreta as instruções e o FLUX edita a imagem original em vez de recriar tudo somente pelo texto. A preservação de rostos melhora, mas não é garantida; o upload é obrigatório.",model_runtime_notice:"Modo texto → imagem: escreva um prompt para gerar uma imagem com FLUX. Para usar uma imagem enviada como referência, selecione Qwythos. Filas e limites do provedor podem variar.",qwythos_image_button:"Editar imagem de referência",reference_image_label:"Imagem de entrada (obrigatória neste modo)",reference_drop_title:"Arraste uma imagem para cá ou toque para escolher",reference_drop_hint:"Use a câmera, a galeria ou os arquivos do dispositivo · imagens de até 12 MB",reference_camera:"Tirar foto",reference_gallery:"Abrir galeria",reference_browse:"Escolher arquivo",reference_image_help:"Envie uma imagem de até 12 MB e descreva as alterações. O Qwythos interpreta as instruções e o FLUX usa a imagem original como base de edição, com baixa intensidade para ajudar a manter a identidade e os rostos. Alterações drásticas podem mudar a aparência.",reference_image_required:"Envie uma imagem de referência para usar o fluxo Imagem → texto → imagem.",reference_image_too_large:"A imagem original deve ter no máximo 12 MB; a versão preparada para envio é limitada a 3 MB.",reference_image_type:"Selecione uma imagem que seu navegador consiga abrir.",reference_image_read_error:"Não foi possível ler a imagem selecionada.",reference_image_clear:"Remover imagem",reference_image_status:"Nenhuma imagem selecionada.",reference_image_processing:"Preparando imagem para envio…",reference_image_added:"Imagem preparada e pronta para ser enviada ao Qwythos.",reference_image_unsupported:"O navegador não conseguiu abrir ou converter este arquivo de imagem. Tente outro formato.",reference_image_uploading:"Convertendo e enviando a imagem e as instruções para o Qwythos…",aspect_label:"Proporção",quality_label:"Etapas de geração",notice_limits:"Entre com Google, GitHub, Yahoo ou e-mail e senha. Limite por conta e por modelo: até 15 edições Qwythos por hora e até 10 solicitações por hora nos demais modelos; a disponibilidade do provedor pode variar.",generate_button:"Gerar imagem",responsible_note:"Ao gerar, você concorda em usar o serviço de forma responsável.",result_eyebrow:"RESULTADO",result_title:"Seu resultado",empty_title:"Sua imagem começa aqui",empty_desc:"O resultado aparecerá nesta área depois da geração.",video_result_title:"Seu vídeo",video_empty_title:"Seu vídeo aparecerá aqui",video_empty_desc:"O vídeo gerado será exibido nesta área quando estiver pronto.",qwen_chat_title:"Conversa com Qwen",qwen_empty_title:"Converse com o Qwen",qwen_empty_desc:"Digite uma pergunta no campo abaixo para iniciar a conversa.",qwen_user_label:"Você",qwen_assistant_label:"Qwen",qwen_thinking:"Pensando…",qwen_timeout:"O Qwen não respondeu dentro do limite de 285 segundos desta solicitação. Confira os logs do Space; antes de repetir, aguarde um pouco porque a inferência anterior pode ainda estar na fila.",request_timeout:"A solicitação demorou demais e foi encerrada. Confira o status do Space e tente novamente mais tarde.",loading_title:"Preparando sua imagem...",loading_desc:"Enviando o prompt para o modelo de IA.",loading_note:"Isso pode levar alguns minutos na cota gratuita.",ready_status:"Pronto para criar.",how_eyebrow:"UM HUB · VÁRIAS TAREFAS",how_title:"Da ideia ao resultado.",step1_title:"Escreva sua ideia",step1_desc:"Use um prompt original. Você controla a descrição, sem texto fixo escondido no código.",step2_title:"Escolha o modelo",step2_desc:"O hub encaminha o pedido ao modelo selecionado e apresenta o resultado como imagem, vídeo ou texto, conforme a tarefa e a disponibilidade do backend.",step3_title:"Confira o resultado",step3_desc:"Visualize a imagem, assista ao vídeo ou leia a resposta textual. Baixe os arquivos de mídia quando houver suporte.",security_title:"Limites de uso · proteção contra abuso",security_desc:"Somente usuários autenticados com Google, GitHub, Yahoo ou e-mail e senha podem gerar conteúdo. O backend valida a sessão Firebase e aplica limites por modelo: até 15 edições Qwythos por hora e até 10 solicitações por hora em cada outro modelo.",space_feature_eyebrow:"EXECUÇÃO DE MODELOS · HUGGING FACE",space_feature_title:"Conheça o Space do ErikrafT AI",space_feature_desc:"O Space do Hugging Face é o ambiente que executa os modelos de IA por trás do ErikrafT AI. Explore a página do Space para acompanhar a aplicação e seus recursos; o processamento pode variar conforme a disponibilidade, a fila e os limites de hardware.",space_feature_open:"Abrir Space no Hugging Face ↗",space_feature_source:"Código aberto do Space ↗",github_feature_eyebrow:"CÓDIGO ABERTO · COMUNIDADE",github_feature_title:"Explore o repositório do ErikrafT AI",github_feature_desc:"Consulte o código-fonte, relate bugs ou proponha melhorias. Antes de abrir uma issue ou pull request, confira as orientações de contribuição e o código de conduta.",github_feature_repo:"Abrir repositório ↗",github_feature_issues:"Relatar issue ↗",github_feature_pulls:"Criar pull request ↗",quota_title:"Cota gratuita e limites do provedor",quota_intro:"O ErikrafT AI envia as solicitações para um Space do Hugging Face. Os limites do site e os limites de computação do provedor são diferentes.",quota_site_label:"LIMITES DO ERIKRAFT AI",quota_site_value:"Até 15 edições Qwythos por hora · até 10 solicitações por hora nos demais modelos",quota_site_desc:"É necessária uma sessão Firebase válida por Google, GitHub ou e-mail e senha. O backend aplica limites transacionais separados por modelo: até 15 edições Qwythos por hora e até 10 solicitações por hora em cada outro modelo.",quota_gpu_label:"HUGGING FACE ZEROGPU · SE APLICÁVEL",quota_gpu_value:"2 min/dia sem autenticação · 5 min/dia para conta Free",quota_gpu_desc:"Quando o Space usa ZeroGPU, o Hugging Face documenta cotas diárias de tempo de GPU por categoria de conta. A cota reinicia 24 horas após o primeiro uso de GPU, e o saldo restante afeta a prioridade na fila. É tempo de computação, não um número garantido de imagens.",quota_availability_label:"DISPONIBILIDADE DO SPACE",quota_availability_value:"Filas, inicializações e suspensões podem ocorrer",quota_availability_desc:"O hardware gratuito pode ficar temporariamente indisponível ou precisar ser reiniciado após inatividade. No hardware CPU Basic, o Hugging Face informa suspensão após 48 horas sem atividade. Carregar um modelo grande também pode demorar.",quota_note:"A cota ZeroGPU só se aplica se este Space estiver usando esse hardware. A cota do provedor é independente dos limites do ErikrafT AI e não garante uma quantidade de imagens por dia nem um tempo de resposta.",quota_link_space:"Abrir Space utilizado pelo ErikrafT AI ↗",quota_link_zerogpu:"Cotas oficiais do ZeroGPU ↗",quota_link_sleep:"Regras de suspensão dos Spaces ↗",studio_login_eyebrow:"AUTENTICAÇÃO NECESSÁRIA",studio_login_title:"Entre para gerar imagens",studio_login_desc:"O gerador e os resultados ficam disponíveis depois de entrar com Google, GitHub, Yahoo ou e-mail e senha.",studio_google_button:"Continuar com Google",studio_github_button:"Continuar com GitHub",more_login_options:"Mais opções de cadastro e login",yahoo_login_button:"Continuar com Yahoo!",studio_login_note:"Até 15 edições Qwythos por hora e até 10 solicitações por hora em cada outro modelo. A disponibilidade do Hugging Face pode variar.",auth_unavailable:"A autenticação está indisponível. Tente novamente mais tarde ou informe o administrador.",auth_required_error:"Entre com Google, GitHub, Yahoo ou uma conta de e-mail verificada antes de gerar conteúdo.",auth_provider_error:"Entre usando Google, GitHub, Yahoo ou uma conta de e-mail verificada para continuar.",email_separator:"OU USE E-MAIL E SENHA",email_label:"E-mail",password_label:"Senha",email_placeholder:"voce@exemplo.com",password_placeholder:"Mínimo de 6 caracteres",email_sign_in:"Entrar com e-mail",create_account:"Criar conta",forgot_password:"Esqueci minha senha",reset_title:"Redefinir senha",reset_desc:"Informe seu e-mail para receber o link oficial do Firebase. Você também pode colar abaixo o link ou o código de redefinição.",reset_email_label:"E-mail da conta",reset_send_link:"Enviar link de redefinição",reset_code_label:"Link ou código recebido por e-mail",reset_code_placeholder:"Cole o link completo ou o código oobCode",reset_new_password:"Nova senha",reset_confirm_password:"Confirmar nova senha",reset_confirm_button:"Salvar nova senha",reset_back:"Voltar ao login",reset_link_detected:"Link de redefinição detectado. Confirme o e-mail e defina uma nova senha.",reset_code_required:"Cole o link ou código de redefinição recebido por e-mail.",reset_password_mismatch:"As senhas não coincidem.",reset_email_mismatch:"O link de redefinição não corresponde ao e-mail informado.",reset_password_success:"Senha redefinida. Você já pode entrar com a nova senha.",reset_code_expired:"Este link expirou. Solicite um novo e-mail de redefinição.",reset_code_invalid:"Este link ou código é inválido ou já foi usado.",modal_auth_eyebrow:"SUA CONTA",modal_auth_title:"Entre ou crie sua conta",modal_auth_desc:"Use Google, GitHub, Yahoo ou seu e-mail e senha para continuar.",google_login_button:"Continuar com Google",github_login_button:"Continuar com GitHub",modal_auth_note:"A autenticação e a senha são gerenciadas pelo Firebase.",email_required:"Informe seu endereço de e-mail.",invalid_email:"Informe um endereço de e-mail válido.",password_required:"Digite sua senha.",weak_password:"A senha precisa ter pelo menos 6 caracteres.",email_already_in_use:"Este e-mail já está cadastrado. Entre ou redefina sua senha.",invalid_credentials:"E-mail ou senha incorretos.",too_many_requests:"Muitas tentativas. Aguarde antes de tentar novamente.",network_error:"Falha de conexão. Verifique sua internet e tente novamente.",email_provider_disabled:"O login por e-mail e senha não está habilitado no Firebase.",verification_email_sent:"Conta criada. Enviamos um link de verificação para seu e-mail. Confirme-o antes de entrar.",email_verification_required:"Seu e-mail ainda não foi verificado. Enviamos um novo link; confirme-o antes de entrar.",reset_email_sent:"Se existir uma conta com esse e-mail, enviaremos instruções para redefinir a senha.",reset_email_failed:"Não foi possível enviar o e-mail de redefinição. Verifique o endereço e tente novamente.",auth_domain_error:"Este domínio não está autorizado no Firebase Authentication.",auth_failed:"Não foi possível entrar. Tente novamente.",generation_http_error:"A geração falhou",provider_image_missing:"O Space não retornou uma imagem reconhecida.",support_project:"APOIE O PROJETO",donate_title:"Ajude a manter o projeto aberto.",donate_desc:"Se o ErikrafT AI™ é útil para você, contribua com Bitcoin. Confira a carteira antes de enviar; transações na blockchain são irreversíveis.",primary_account:"Conta principal",email_account:"Conta de e-mail",copy_address:"Copiar endereço",copied:"Endereço copiado!",open_wallet:"Abrir na carteira ↗",scan_qr:"Escaneie com sua carteira Bitcoin",bitcoin_note:"Envie apenas Bitcoin pela rede Bitcoin. Sempre confira o endereço na sua carteira antes de confirmar.",history_eyebrow:"SUA BIBLIOTECA",history_title:"Histórico de criações e conversas",history_desc:"Histórico guarda prompts, mensagens e links. A lixeira apaga o registro, não cópias de terceiros.",history_refresh:"Atualizar",history_loading:"Carregando histórico…",footer_text:"Open source · Construído por ErikrafT",generate:"Gerar imagem",generating:"Gerando...",validating:"Validando o limite de uso...",image_ready:"Imagem pronta.",image_load_error:"A imagem temporária não pôde ser carregada. Tente gerar novamente.",generation_error:"Não foi possível gerar a imagem."
  },
  "en": {
    language_label:"Language",
    mcp_title:"Custom MCP servers",mcp_intro:"Connect MCP tools to your Qwen conversation. Servers are saved only to your account.",mcp_add:"Add server",mcp_name_label:"Name",mcp_name_placeholder:"Custom tool",mcp_description_label:"Description (optional)",mcp_description_placeholder:"Briefly explain what it does",mcp_connection_label:"Connection",mcp_connection_url:"Server URL",mcp_connection_tunnel:"Existing public HTTPS tunnel endpoint",mcp_tunnel_note:"The tunnel must already be running and publicly exposed; this site does not create or manage tunnels.",mcp_url_label:"Server URL",mcp_auth_label:"Authentication",mcp_auth_oauth:"OAuth (access token)",mcp_auth_none:"No authentication",mcp_auth_mixed:"OAuth or no authentication",mcp_token_label:"OAuth access token",mcp_token_placeholder:"Paste access token",mcp_token_note:"The token is encrypted in MongoDB Atlas and never returned to the browser. This version accepts existing OAuth tokens; automatic OAuth authorization is not implemented yet.",mcp_trust:"I understand the risks and trust this MCP server.",mcp_write_tools:"Allow tools that create, edit, or delete external data.",mcp_read_only:"Only tools explicitly marked read-only by the server are enabled by default.",mcp_write_enabled:"Write-capable tools enabled",mcp_read_only_enabled:"Read-only by default",mcp_warning:"MCP servers may receive data sent to the model and perform actions in connected services. Connect only servers you trust.",mcp_save:"Connect and save",mcp_cancel:"Cancel",mcp_empty:"No MCP servers connected yet.",mcp_connecting:"Validating endpoint and discovering tools…",mcp_connected:"MCP server connected and tools discovered.",mcp_load_error:"Could not load MCP servers.",mcp_name_required:"Enter a server name.",mcp_url_required:"Enter the server HTTPS URL.",mcp_trust_required:"Confirm that you trust this MCP server.",mcp_delete:"Remove",mcp_delete_confirm:"Remove this MCP server from your account?",mcp_deleted:"MCP server removed.",mcp_auth_required:"Sign in to manage MCP servers.",
    account_visitor:"Visitor",account_connected:"Signed in",sign_in:"Sign in",sign_out:"Sign out",
    aspect_square:"Square · 1:1",aspect_landscape:"Landscape · 4:3",aspect_portrait:"Portrait · 3:4",
    quality_standard:"Standard · 20 steps",quality_detailed:"Detailed · 28 steps",
    voice_audio_label:"Voice reference audio",voice_upload_label:"Upload audio file",voice_record_start:"Start recording",voice_record_stop:"Stop recording",voice_record_timer_label:"Recording duration",voice_audio_remove:"Remove uploaded audio",voice_initial_status:"Upload a file or record a voice sample.",voice_sample_note:"Use a clear 10–60 second sample with minimal background noise. Audio is converted to 16 kHz mono WAV before upload. Language is detected from the reference audio, not the website language. Clone only your own voice or a voice you have permission to use.",
    generated_image_alt:"AI-generated image",footer_aria_label:"ErikrafT AI footer",modal_close_label:"Close",huggingface_logo_alt:"Hugging Face logo",
    model_selector_kicker:"MODEL ROUTER",model_search_label:"Search models and tasks",model_search_placeholder:"Search: generate text, chatbot, image, video, audio…",model_filter_label:"Filter by task",filter_all:"All tasks",filter_image:"Generate images",filter_video:"Generate videos",filter_text:"Generate text",filter_chatbot:"Chatbot / chat",filter_audio:"Audio / voice",model_filter_empty:"No models match your search.",model_filter_count:"models found",
    nav_studio:"AI Hub",nav_how:"How it works",nav_donate:"Donate",nav_source:"Source code ↗",footer_privacy:"Privacy",footer_terms:"Terms of Use",bitcoin_qr_primary_label:"Bitcoin QR code for the main account",bitcoin_qr_email_label:"Bitcoin QR code for the email account",hero_eyebrow:"AI MODEL HUB · OPEN SOURCE",hero_title:"Your own personal J.A.R.V.I.S.",hero_title_emphasis:"A personal AI assistant, designed around you.",hero_lead:"Explore image, video, and text workflows in one open-source hub. Choose a model and the interface adapts to its task, subject to backend availability.",meta_prompt:"Custom prompts",meta_login:"Free account",meta_limits:"Abuse protection",studio_eyebrow:"ONE HUB · MULTIPLE MODELS",studio_title:"AI model hub",studio_title_accent:".",studio_intro:"Choose an available model. The inputs, guidance, and result area change to match the selected task.",prompt_label:"Your prompt",prompt_placeholder:"E.g. A futuristic train station in a forest, cinematic blue light, soft mist, detailed composition...",prompt_help:"Describe the subject, setting, lighting, and style.",model_label:"Model and task",model_help:"FLUX turns text into an image. To use a reference image, select Qwythos; the inputs change with the selected model.",qwythos_help:"Upload an image and describe the changes. Qwythos interprets the image and FLUX edits the actual reference image at low strength to help preserve faces, appearance, and composition. Large changes may still alter details.",qwythos_runtime_notice:"Qwythos interprets the instructions and FLUX edits the original image instead of recreating everything from text alone. Face preservation is improved but not guaranteed; an upload is required.",model_runtime_notice:"Text → image mode: write a prompt to generate an image with FLUX. To start from an uploaded reference, select Qwythos. Provider queues and limits may vary.",qwythos_image_button:"Edit reference image",reference_image_label:"Input image (required for this task)",reference_drop_title:"Drop an image here or tap to choose",reference_drop_hint:"Use your camera, photo gallery, or device files · images up to 12 MB",reference_camera:"Take a photo",reference_gallery:"Open photo gallery",reference_browse:"Choose file",reference_image_help:"Upload an image up to 12 MB and describe the edits. Qwythos interprets the instructions and FLUX uses the original image as the editing base, with low strength to help preserve identity and faces. Drastic edits can still change appearance.",reference_image_required:"Upload a reference image to use the image → text → image workflow.",reference_image_too_large:"The original image must be 12 MB or smaller; the prepared upload is capped at 3 MB.",reference_image_type:"Choose an image file your browser can open.",reference_image_read_error:"Could not read the selected image.",reference_image_clear:"Remove image",reference_image_status:"No image selected.",reference_image_processing:"Preparing image for upload…",reference_image_added:"Image prepared and ready to send to Qwythos.",reference_image_unsupported:"The browser could not open or convert this image file. Try another format.",reference_image_uploading:"Converting and sending the image and instructions to Qwythos…",aspect_label:"Aspect ratio",quality_label:"Generation steps",notice_limits:"Sign in with Google, GitHub, Yahoo, or email and password. Per-account, per-model limits: up to 15 Qwythos edits per hour and up to 10 requests per hour for each other model; provider availability may vary.",generate_button:"Generate image",responsible_note:"By generating, you agree to use the service responsibly.",result_eyebrow:"RESULT",result_title:"Your result",empty_title:"Your image starts here",empty_desc:"Your result will appear here after generation.",video_result_title:"Your video",video_empty_title:"Your video will appear here",video_empty_desc:"The generated video will be displayed in this area when it is ready.",qwen_chat_title:"Chat with Qwen",qwen_empty_title:"Chat with Qwen",qwen_empty_desc:"Type a question in the prompt field below to start the conversation.",qwen_user_label:"You",qwen_assistant_label:"Qwen",qwen_thinking:"Thinking…",qwen_timeout:"Qwen did not respond within this request’s 285-second timeout. Check the Space logs; wait a little before retrying because the previous inference may still be queued.",request_timeout:"The request took too long and was stopped. Check the Space status and try again later.",loading_title:"Preparing your image...",loading_desc:"Sending the prompt to the AI model.",loading_note:"This may take a few minutes on the free tier.",ready_status:"Ready to create.",how_eyebrow:"ONE HUB · MULTIPLE TASKS",how_title:"From idea to output.",step1_title:"Write your idea",step1_desc:"Use an original prompt. You control the description, with no hidden fixed text in the code.",step2_title:"Choose a model",step2_desc:"The hub routes your request to the selected model and displays an image, video, or text response according to the task and backend availability.",step3_title:"Review the result",step3_desc:"View the image, watch the video, or read the text response. Download media files when supported.",security_title:"Usage limits · abuse protection",security_desc:"Only users authenticated with Google, GitHub, Yahoo, or email and password can generate content. The backend validates the Firebase session and enforces per-model limits: up to 15 Qwythos edits per hour and up to 10 requests per hour for each other model.",space_feature_eyebrow:"MODEL RUNTIME · HUGGING FACE",space_feature_title:"Explore the ErikrafT AI Space",space_feature_desc:"The Hugging Face Space is the environment that runs the AI models behind ErikrafT AI. Visit the Space page to explore the app and its resources; processing may vary with availability, queueing, and hardware limits.",space_feature_open:"Open Space on Hugging Face ↗",space_feature_source:"Open-source Space code ↗",github_feature_eyebrow:"OPEN SOURCE · COMMUNITY",github_feature_title:"Explore the ErikrafT AI repository",github_feature_desc:"Browse the source code, report bugs, or propose improvements. Before opening an issue or pull request, review the contribution guidelines and code of conduct.",github_feature_repo:"Open repository ↗",github_feature_issues:"Report an issue ↗",github_feature_pulls:"Create a pull request ↗",quota_title:"Free-tier quotas and provider limits",quota_intro:"ErikrafT AI sends image requests to a Hugging Face Space. This website’s limits are separate from the provider’s compute limits.",quota_site_label:"ERIKRAFT AI LIMITS",quota_site_value:"Up to 15 Qwythos edits per hour · up to 10 requests per hour for each other model",quota_site_desc:"A valid Firebase session from Google, GitHub, or email and password is required. The backend enforces separate transactional quotas per model: up to 15 Qwythos edits per hour and up to 10 requests per hour for each other model.",quota_gpu_label:"HUGGING FACE ZEROGPU · IF APPLICABLE",quota_gpu_value:"2 min/day unauthenticated · 5 min/day for a Free account",quota_gpu_desc:"When a Space uses ZeroGPU, Hugging Face documents daily GPU-time quotas by account tier. The quota resets 24 hours after first GPU use, and remaining quota affects queue priority. This is compute time, not a guaranteed number of images.",quota_availability_label:"SPACE AVAILABILITY",quota_availability_value:"Queues, cold starts, and suspensions may occur",quota_availability_desc:"Free hardware may be temporarily unavailable or need to restart after inactivity. On CPU Basic hardware, Hugging Face documents suspension after 48 hours without activity. Loading a large model can also take time.",quota_note:"The ZeroGPU quota only applies if this Space uses that hardware. Provider quota is independent of ErikrafT AI’s limits and does not guarantee a number of images per day or a response time.",quota_link_space:"Open the Space used by ErikrafT AI ↗",quota_link_zerogpu:"Official ZeroGPU quotas ↗",quota_link_sleep:"Spaces sleep and lifecycle rules ↗",studio_login_eyebrow:"SIGN-IN REQUIRED",studio_login_title:"Sign in to generate images",studio_login_desc:"The generator and results are available after you sign in with Google, GitHub, Yahoo, or email and password.",studio_google_button:"Continue with Google",studio_github_button:"Continue with GitHub",more_login_options:"More sign-up and sign-in options",yahoo_login_button:"Continue with Yahoo!",studio_login_note:"Up to 15 Qwythos edits per hour and up to 10 requests per hour for each other model. Hugging Face availability may vary.",auth_unavailable:"Authentication is unavailable. Try again later or contact the administrator.",auth_required_error:"Sign in with Google, GitHub, Yahoo, or a verified email account before generating content.",auth_provider_error:"Sign in using Google, GitHub, Yahoo, or a verified email account to continue.",email_separator:"OR USE EMAIL AND PASSWORD",email_label:"Email",password_label:"Password",email_placeholder:"you@example.com",password_placeholder:"At least 6 characters",email_sign_in:"Sign in with email",create_account:"Create account",forgot_password:"Forgot password?",reset_title:"Reset your password",reset_desc:"Enter your email to receive the official Firebase link. You can also paste the reset link or code below.",reset_email_label:"Account email",reset_send_link:"Send reset link",reset_code_label:"Reset link or code from email",reset_code_placeholder:"Paste the full link or the oobCode",reset_new_password:"New password",reset_confirm_password:"Confirm new password",reset_confirm_button:"Save new password",reset_back:"Back to sign in",reset_link_detected:"Reset link detected. Confirm the email and set a new password.",reset_code_required:"Paste the password-reset link or code received by email.",reset_password_mismatch:"The passwords do not match.",reset_email_mismatch:"The reset link does not match the email you entered.",reset_password_success:"Password reset successfully. You can now sign in with your new password.",reset_code_expired:"This link has expired. Request a new password-reset email.",reset_code_invalid:"This link or code is invalid or has already been used.",modal_auth_eyebrow:"YOUR ACCOUNT",modal_auth_title:"Sign in or create your account",modal_auth_desc:"Use Google, GitHub, Yahoo, or your email and password to continue.",google_login_button:"Continue with Google",github_login_button:"Continue with GitHub",modal_auth_note:"Authentication and password handling are managed by Firebase.",email_required:"Enter your email address.",invalid_email:"Enter a valid email address.",password_required:"Enter your password.",weak_password:"Your password must contain at least 6 characters.",email_already_in_use:"This email is already registered. Sign in or reset your password.",invalid_credentials:"Incorrect email or password.",too_many_requests:"Too many attempts. Please wait before trying again.",network_error:"Connection failed. Check your internet connection and try again.",email_provider_disabled:"Email and password sign-in is not enabled in Firebase.",verification_email_sent:"Account created. We sent a verification link to your email. Verify it before signing in.",email_verification_required:"Your email has not been verified yet. We sent a new link; verify it before signing in.",reset_email_sent:"If an account exists for this email, password-reset instructions will be sent.",reset_email_failed:"Could not send the password-reset email. Check the address and try again.",auth_domain_error:"This domain is not authorized in Firebase Authentication.",auth_failed:"Sign-in failed. Please try again.",generation_http_error:"Image generation failed",provider_image_missing:"The Space did not return a recognized image.",support_project:"SUPPORT THE PROJECT",donate_title:"Help keep the project open.",donate_desc:"If ErikrafT AI™ is useful to you, support it with Bitcoin. Verify the wallet before sending; blockchain transactions are irreversible.",primary_account:"Primary account",email_account:"Email account",copy_address:"Copy address",copied:"Address copied!",open_wallet:"Open in wallet ↗",scan_qr:"Scan with your Bitcoin wallet",bitcoin_note:"Send Bitcoin only over the Bitcoin network. Always verify the address in your wallet before confirming.",history_eyebrow:"YOUR LIBRARY",history_title:"Creation and conversation history",history_desc:"History stores prompts, messages and links. Trash deletes the record, not third-party copies.",history_refresh:"Refresh",history_loading:"Loading history…",footer_text:"Open source · Built by ErikrafT",generate:"Generate image",generating:"Generating...",validating:"Checking usage limit...",image_ready:"Image ready.",image_load_error:"The temporary image could not be loaded. Try generating again.",generation_error:"Could not generate the image."
  }
};
translations["pt-BR"].donate_desc = "Se o ErikrafT AI™ é útil para você, apoie o projeto usando uma das 84 redes e criptomoedas disponíveis. Confira a rede e o endereço antes de enviar; transações na blockchain são irreversíveis.";
translations["pt-BR"].bitcoin_note = "Confira a rede e o endereço selecionados antes de enviar. Transações na blockchain são irreversíveis.";
translations.en.bitcoin_note = "Verify the selected network and address before sending. Blockchain transactions are irreversible.";
translations.en.donate_desc = "If ErikrafT AI™ is useful to you, support the project using one of the 84 available networks and cryptocurrencies. Verify the network and address before sending; blockchain transactions are irreversible.";
translations["pt-BR"].crypto_payment_methods = "Métodos de pagamento";
translations.en.crypto_payment_methods = "Payment methods";
Object.assign(translations["pt-BR"], {
  filter_image_to_json: "Imagem → Prompt JSON",
  image_to_json_button: "Converter imagem em JSON",
  image_to_json_help: "Envie uma imagem para criar um blueprint JSON detalhado, com texto OCR, cores, camadas, posições, tipografia e um prompt de recriação para texto → imagem.",
  image_to_json_prompt_label: "Imagem a analisar",
  image_to_json_drop_title: "Envie ou arraste uma imagem para analisar",
  image_to_json_drop_hint: "Foto, arte, logotipo, banner, captura de tela ou infográfico · até 12 MB",
  image_to_json_reference_help: "O modelo multimodal cria um JSON independente da referência. OCR, fontes, dimensões e coordenadas são estimativas e podem conter erros; 100% de fidelidade não é garantido.",
  image_to_json_uploading: "Enviando a imagem para análise visual e criação do JSON…",
  image_to_json_ready: "Blueprint JSON gerado. Revise os detalhes estimados antes de reutilizar o prompt.",
  image_to_json_copy: "Copiar JSON",
  image_to_json_download: "Baixar JSON",
  image_to_json_copied: "JSON copiado para a área de transferência.",
  image_to_json_copy_error: "Não foi possível copiar automaticamente. Selecione e copie o JSON manualmente.",
  image_to_json_downloaded: "Download do JSON iniciado.",
  image_to_json_invalid_json: "O modelo retornou JSON inválido. Tente analisar a imagem novamente.",
  image_to_json_required: "Envie uma imagem antes de converter para JSON.",
  image_to_json_history_prompt: "Blueprint JSON gerado a partir de uma imagem",
  image_to_json_result_title: "Blueprint visual em JSON",
  image_to_json_image_status: "Nenhuma imagem selecionada para análise.",
  image_to_json_image_added: "Imagem preparada para análise visual e conversão em JSON.",
  auth_provider_disabled: "Este provedor de login está desativado no Firebase Authentication. Confira a configuração do provedor.",
  auth_account_conflict: "Este e-mail já está associado a outro método de login. Entre pelo método original ou configure a vinculação de contas.",
  auth_browser_unsupported: "Este navegador não abriu a janela de login. Tente novamente; o site usará o redirecionamento quando possível.",
  auth_storage_blocked: "O Firefox bloqueou o armazenamento usado na autenticação. Confira se o domínio ai.erikraft.com está autorizado e tente novamente.",
  auth_cancelled: "O login foi cancelado ou não foi concluído. Tente novamente.",
  auth_in_progress: "Já existe uma tentativa de login em andamento. Conclua-a ou recarregue a página e tente de novo.",
  auth_redirect_incomplete: "O login não foi concluído. Escolha o provedor e tente novamente."
});
Object.assign(translations.en, {
  filter_image_to_json: "Image → JSON prompt",
  image_to_json_button: "Convert image to JSON",
  image_to_json_help: "Upload an image to create a detailed JSON blueprint with OCR text, colors, layers, positions, typography, and a recreation prompt for text → image.",
  image_to_json_prompt_label: "Image to analyze",
  image_to_json_drop_title: "Upload or drop an image to analyze",
  image_to_json_drop_hint: "Photo, artwork, logo, banner, screenshot, or infographic · up to 12 MB",
  image_to_json_reference_help: "A multimodal model creates JSON independent of the reference. OCR, fonts, dimensions, and coordinates are estimates and may be wrong; 100% fidelity is not guaranteed.",
  image_to_json_uploading: "Uploading image for visual analysis and JSON creation…",
  image_to_json_ready: "JSON blueprint generated. Review estimated details before reusing the prompt.",
  image_to_json_copy: "Copy JSON",
  image_to_json_download: "Download JSON",
  image_to_json_copied: "JSON copied to the clipboard.",
  image_to_json_copy_error: "Could not copy automatically. Select and copy the JSON manually.",
  image_to_json_downloaded: "JSON download started.",
  image_to_json_invalid_json: "The model returned invalid JSON. Try analyzing the image again.",
  image_to_json_required: "Upload an image before converting to JSON.",
  image_to_json_history_prompt: "JSON blueprint generated from an image",
  image_to_json_result_title: "Visual JSON blueprint",
  image_to_json_image_status: "No image selected for analysis.",
  image_to_json_image_added: "Image prepared for visual analysis and JSON conversion.",
  auth_provider_disabled: "This sign-in provider is disabled in Firebase Authentication. Check the provider configuration.",
  auth_account_conflict: "This email is already associated with another sign-in method. Use the original method or configure account linking.",
  auth_browser_unsupported: "This browser could not open the sign-in window. Try again; the site will use a redirect when possible.",
  auth_storage_blocked: "Firefox blocked storage used by authentication. Check that ai.erikraft.com is authorized and try again.",
  auth_cancelled: "Sign-in was cancelled or did not finish. Please try again.",
  auth_in_progress: "A sign-in attempt is already in progress. Finish it, or reload the page and try again.",
  auth_redirect_incomplete: "Sign-in did not complete. Choose the provider and try again."
});
function detectBrowserLanguage(){const candidates=[...(navigator.languages||[]),navigator.language||""];for(const locale of candidates){const normalized=locale.toLowerCase();if(normalized.startsWith("pt"))return "pt-BR";if(normalized.startsWith("en"))return "en";}return "en";}
function setLanguage(language){
  const selected=translations[language]?language:"pt-BR";
  const dict=translations[selected];
  document.documentElement.lang=selected;
  document.querySelectorAll(".custom-audio-player").forEach((player) => {
    const audio = player.querySelector("audio");
    const toggle = player.querySelector(".custom-audio-toggle");
    const progress = player.querySelector(".custom-audio-progress");
    if (toggle) toggle.setAttribute("aria-label", audio && !audio.paused && !audio.ended
      ? (selected === "en" ? "Pause audio" : "Pausar áudio")
      : (selected === "en" ? "Play audio" : "Reproduzir áudio"));
    if (progress) progress.setAttribute("aria-label", selected === "en" ? "Audio progress" : "Progresso do áudio");
  });
  const seo = selected === "en"
    ? { title: "ErikrafT AI™ — AI Model Hub", description: "Explore an open-source AI hub for image, video, and text workflows using multiple models.", ogTitle: "ErikrafT AI™ — AI Model Hub", ogDescription: "Open-source AI hub for FLUX image generation, Qwythos image-guided workflows, Cosmos video, and Qwen text when available." }
    : { title: "ErikrafT AI™ — Hub de modelos de IA", description: "Explore um hub de IA de código aberto para fluxos de imagem, vídeo e texto com vários modelos.", ogTitle: "ErikrafT AI™ — Hub de modelos de IA", ogDescription: "Hub de IA de código aberto para imagens com FLUX, fluxos com imagem de referência via Qwythos, vídeos com Cosmos e texto com Qwen quando disponíveis." };
  document.title = seo.title;
  const setMeta = (selector, value) => { const element = document.querySelector(selector); if (element) element.setAttribute("content", value); };
  setMeta('meta[name="description"]', seo.description);
  setMeta('meta[property="og:title"]', seo.ogTitle);
  setMeta('meta[property="og:description"]', seo.ogDescription);
  setMeta('meta[name="twitter:title"]', seo.ogTitle);
  setMeta('meta[name="twitter:description"]', seo.ogDescription);
  function renderLocalizedText(el, key) {
    if (!Object.prototype.hasOwnProperty.call(dict, key)) return;
    if (key === "hero_title") {
      const title = dict.hero_title;
      const jarvis = "J.A.R.V.I.S.";
      const jarvisIndex = title.indexOf(jarvis);
      const titleNodes = [];
      if (jarvisIndex === -1) {
        titleNodes.push(document.createTextNode(title));
      } else {
        if (jarvisIndex > 0) titleNodes.push(document.createTextNode(title.slice(0, jarvisIndex)));
        const jarvisWord = document.createElement("span");
        jarvisWord.className = "hero-jarvis";
        jarvisWord.textContent = jarvis;
        titleNodes.push(jarvisWord);
        if (jarvisIndex + jarvis.length < title.length) {
          titleNodes.push(document.createTextNode(title.slice(jarvisIndex + jarvis.length)));
        }
      }
      const emphasis = document.createElement("span");
      emphasis.textContent = dict.hero_title_emphasis;
      el.replaceChildren(...titleNodes, document.createElement("br"), emphasis);
      return;
    }
    if (key === "studio_title") {
      const accent = document.createElement("span");
      accent.className = "accent";
      accent.textContent = dict.studio_title_accent;
      el.replaceChildren(document.createTextNode(dict.studio_title), accent);
      return;
    }
    el.textContent = dict[key];
  }
  document.querySelectorAll("[data-i18n]").forEach(el => {
    renderLocalizedText(el, el.dataset.i18n);
  });
  document.querySelectorAll("[data-i18n-aria-label]").forEach(el=>{const key=el.dataset.i18nAriaLabel;if(dict[key])el.setAttribute("aria-label",dict[key]);});
  document.querySelectorAll("[data-i18n-placeholder]").forEach(el=>{const key=el.dataset.i18nPlaceholder;if(dict[key])el.setAttribute("placeholder",dict[key]);});
  document.querySelectorAll("[data-i18n-alt]").forEach(el=>{const key=el.dataset.i18nAlt;if(dict[key])el.setAttribute("alt",dict[key]);});
  $("language-select").value=selected;
  $("language-flag").src=selected==="en"?"/assets/english_language_flag.svg":"/assets/brazil_flag.svg";
  $("language-flag").alt=selected==="en"?"English":"Português (Brasil)";
  const accountLabel=$("account-label");
  if(accountLabel) accountLabel.textContent=accountUser ? (accountUser.displayName || accountUser.email || dict.account_connected) : dict.account_visitor;
  filterModels();
  document.dispatchEvent(new CustomEvent("erikraft-language-change",{detail:{language:selected}}));
  try{localStorage.setItem("erikraft-ai-language",selected);}catch{}
}
function languageText(key){return translations[document.documentElement.lang]?.[key]||translations["pt-BR"][key]||key;}
$("language-select").addEventListener("change",()=>{setLanguage($("language-select").value);updateModelSelection();void loadHistory();});
try{const saved=localStorage.getItem("erikraft-ai-language");setLanguage(saved&&translations[saved]?saved:detectBrowserLanguage());}catch{setLanguage(detectBrowserLanguage());}
void consumeOAuthRedirectResult();
const initialAuthAction = new URLSearchParams(window.location.search);
if (initialAuthAction.get("mode") === "resetPassword" && initialAuthAction.get("oobCode")) {
  showPasswordReset(initialAuthAction.get("email") || "");
}
updateModelSelection();
if (!configured) $("studio-auth-error").textContent = languageText("auth_unavailable");

// Bitcoin donation address copying. Both QR codes are bundled SVG assets, with the shared Bitcoin logo layered in the markup.
document.querySelectorAll(".copy-wallet").forEach(button=>button.addEventListener("click",async()=>{
  const original=button.textContent;
  try{await navigator.clipboard.writeText(button.dataset.copy);button.textContent=languageText("copied");}
  catch{const field=document.createElement("textarea");field.value=button.dataset.copy;field.setAttribute("readonly","");field.style.position="fixed";field.style.opacity="0";document.body.appendChild(field);field.select();const copied=document.execCommand("copy");field.remove();button.textContent=copied?languageText("copied"):original;}
  setTimeout(()=>{button.textContent=languageText("copy_address");},1800);
}));

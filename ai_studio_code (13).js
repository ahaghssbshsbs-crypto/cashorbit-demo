// admin.js — CashOrbit Admin App Entry & Orchestrator
import {
  ADMIN_UID,
  auth,
  db,
  isAdminFirebaseConfigured,
  signInWithEmailAndPassword,
  onAuthStateChanged,
  signOut,
  ref,
  onValue,
  query,
  limitToLast,
  logAdminAction
} from "./admin-firebase.js";
import { initAdminUsersModule } from "./admin-users.js";
import { initAdminWithdrawalsModule } from "./admin-withdrawals.js";
import { initAdminSettingsModule } from "./admin-settings.js";
import { initAdminLeaderboardModule } from "./admin-leaderboard.js";

const VIEW_TITLES = {
  dashboard: "Admin Overview",
  users: "Demo User Management",
  withdrawals: "Demo Withdrawal Requests",
  settings: "Platform & Monetag Settings",
  leaderboard: "Leaderboard Controls",
  logs: "Admin Activity Logs"
};

let currentAdminUid = null;
let usersMap = {};
let withdrawalsList = [];
let modulesInitialized = false;
let usersModule = null;
let withdrawalsModule = null;

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function showToast(message, type = "info") {
  const container = document.getElementById("admin-toast-container");
  const el = document.createElement("div");
  el.className = `toast ${type}`;
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => el.remove(), 3200);
}

function askConfirm(title, message) {
  return new Promise((resolve) => {
    const modal = document.getElementById("modal-admin-confirm");
    document.getElementById("confirm-title").textContent = title;
    document.getElementById("confirm-message").textContent = message;
    modal.classList.remove("hidden");

    const yesBtn = document.getElementById("btn-confirm-yes");
    const noBtn = document.getElementById("btn-confirm-no");

    const cleanup = (result) => {
      modal.classList.add("hidden");
      yesBtn.onclick = null;
      noBtn.onclick = null;
      resolve(result);
    };

    yesBtn.onclick = () => cleanup(true);
    noBtn.onclick = () => cleanup(false);
  });
}

function initTelegramContainerIfPresent() {
  const tg = window.Telegram && window.Telegram.WebApp ? window.Telegram.WebApp : null;
  if (!tg) return;
  try {
    tg.ready();
    tg.expand();
    if (typeof tg.setHeaderColor === "function") tg.setHeaderColor("#050a18");
    if (typeof tg.setBackgroundColor === "function") tg.setBackgroundColor("#050a18");
  } catch (_) {}
}

function switchAdminView(viewName) {
  document.querySelectorAll(".admin-view").forEach((v) => v.classList.remove("active"));
  const target = document.getElementById(`admin-view-${viewName}`);
  if (target) target.classList.add("active");

  document.querySelectorAll(".admin-nav-btn").forEach((b) => {
    b.classList.toggle("active", b.dataset.view === viewName);
  });
  document.getElementById("topbar-title").textContent = VIEW_TITLES[viewName] || "Admin App";
}

function renderDashboardKpisAndChart() {
  const userEntries = Object.values(usersMap);
  const totalUsers = userEntries.length;
  const activeUsers = userEntries.filter((u) => (u.profile?.status || "active") === "active").length;
  const totalCoins = userEntries.reduce((sum, u) => sum + Number(u.demoWallet?.totalEarned || 0), 0);
  const totalReferrals = userEntries.reduce((sum, u) => sum + Number(u.stats?.successfulReferrals || 0), 0);

  const todayStr = new Date().toISOString().slice(0, 10);
  const todayCoins = userEntries.reduce((sum, u) => {
    return sum + (u.demoWallet?.lastEarnDate === todayStr ? Number(u.demoWallet?.todayEarned || 0) : 0);
  }, 0);

  const pendingW = withdrawalsList.filter((w) => w.status === "Pending").length;
  const approvedW = withdrawalsList.filter((w) => w.status === "Approved (Demo)").length;

  document.getElementById("stat-total-users").textContent = totalUsers.toLocaleString();
  document.getElementById("stat-active-users").textContent = activeUsers.toLocaleString();
  document.getElementById("stat-total-coins").textContent = totalCoins.toLocaleString();
  document.getElementById("stat-total-referrals").textContent = totalReferrals.toLocaleString();
  document.getElementById("stat-pending-withdrawals").textContent = pendingW.toLocaleString();
  document.getElementById("stat-approved-withdrawals").textContent = approvedW.toLocaleString();
  document.getElementById("stat-today-coins").textContent = `${todayCoins.toLocaleString()} Coins`;

  // Lightweight Custom SVG Bar Chart (Zero external chart library required)
  const metrics = [
    { label: "Users", value: totalUsers, color: "#00e5ff" },
    { label: "Active", value: activeUsers, color: "#2979ff" },
    { label: "Refs", value: totalReferrals, color: "#ffd54f" },
    { label: "Pending", value: pendingW, color: "#ffab00" },
    { label: "Approved", value: approvedW, color: "#00e676" }
  ];
  const maxVal = Math.max(1, ...metrics.map((m) => m.value));
  const chartHeight = 140;

  const barsSvg = metrics
    .map((m, i) => {
      const barH = Math.max(6, Math.round((m.value / maxVal) * 95));
      const x = 18 + i * 66;
      const y = 110 - barH;
      return `
        <g>
          <rect x="${x}" y="${y}" width="38" height="${barH}" rx="8" fill="${m.color}" fill-opacity="0.88" />
          <text x="${x + 19}" y="${y - 6}" text-anchor="middle" fill="#f1f6ff" font-size="11" font-weight="700">${m.value}</text>
          <text x="${x + 19}" y="130" text-anchor="middle" fill="#98a9cc" font-size="11">${m.label}</text>
        </g>
      `;
    })
    .join("");

  document.getElementById("dashboard-chart-wrap").innerHTML = `
    <svg viewBox="0 0 360 ${chartHeight}" width="100%" height="150" role="img" aria-label="Demo metrics chart">
      ${barsSvg}
    </svg>
  `;
}

function startAuthenticatedDataListeners() {
  if (!modulesInitialized) {
    modulesInitialized = true;
    usersModule = initAdminUsersModule({
      getAdminUid: () => currentAdminUid,
      getUsersMap: () => usersMap,
      showToast,
      askConfirm
    });
    withdrawalsModule = initAdminWithdrawalsModule({
      getAdminUid: () => currentAdminUid,
      getWithdrawalsList: () => withdrawalsList,
      showToast,
      askConfirm
    });
    initAdminSettingsModule({
      getAdminUid: () => currentAdminUid,
      showToast
    });
    initAdminLeaderboardModule({
      getAdminUid: () => currentAdminUid,
      showToast,
      askConfirm
    });
  }

  onValue(ref(db, "users"), (snap) => {
    usersMap = snap.val() || {};
    renderDashboardKpisAndChart();
    if (usersModule) usersModule.renderList();
  });

  onValue(ref(db, "withdrawals"), (snap) => {
    const rawByUser = snap.val() || {};
    const flat = [];
    Object.values(rawByUser).forEach((userBuckets) => {
      if (!userBuckets) return;
      Object.values(userBuckets).forEach((item) => {
        if (item) flat.push(item);
      });
    });
    withdrawalsList = flat.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    renderDashboardKpisAndChart();
    if (withdrawalsModule) withdrawalsModule.renderList();
  });

  onValue(query(ref(db, "adminLogs"), limitToLast(40)), (snap) => {
    const items = Object.values(snap.val() || {}).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    const logsEl = document.getElementById("admin-logs-list");
    logsEl.innerHTML = items.length
      ? items
          .map((l) => `
            <div class="list-card">
              <div>
                <strong>${escapeHtml(l.action)}</strong>
                <div class="muted-text">${escapeHtml(l.details)}</div>
                <div class="muted-text">Target: <code>${escapeHtml(l.targetUid)}</code></div>
              </div>
              <span class="muted-text">${l.createdAt ? new Date(l.createdAt).toLocaleString() : ""}</span>
            </div>
          `)
          .join("")
      : `<p class="muted-text">No admin logs recorded yet.</p>`;
  });
}

function bindGlobalAdminEvents() {
  document.querySelectorAll(".admin-nav-btn").forEach((btn) => {
    btn.addEventListener("click", () => switchAdminView(btn.dataset.view));
  });

  document.querySelectorAll("[data-close-modal]").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.getElementById(btn.dataset.closeModal).classList.add("hidden");
    });
  });

  document.getElementById("btn-admin-logout").addEventListener("click", async () => {
    await signOut(auth);
  });

  const loginForm = document.getElementById("admin-login-form");
  const errorEl = document.getElementById("admin-login-error");
  const loginBtn = document.getElementById("btn-admin-login");

  loginForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    errorEl.classList.add("hidden");

    if (!isAdminFirebaseConfigured()) {
      errorEl.textContent = "Configure Firebase & ADMIN_UID in admin-firebase.js first.";
      errorEl.classList.remove("hidden");
      return;
    }

    const email = document.getElementById("admin-email").value.trim();
    const password = document.getElementById("admin-password").value;
    if (!email || !password) return;

    loginBtn.disabled = true;
    loginBtn.textContent = "Signing in...";
    try {
      const cred = await signInWithEmailAndPassword(auth, email, password);
      if (cred.user.uid !== ADMIN_UID) {
        await signOut(auth);
        errorEl.textContent = "Access Denied: This account UID is not the authorized Admin UID.";
        errorEl.classList.remove("hidden");
      } else {
        await logAdminAction(cred.user.uid, "ADMIN_LOGIN", cred.user.uid, "Signed in to Admin App");
      }
    } catch (err) {
      errorEl.textContent = err?.message || "Invalid admin credentials.";
      errorEl.classList.remove("hidden");
    } finally {
      loginBtn.disabled = false;
      loginBtn.textContent = "Sign In to Admin App";
    }
  });
}

initTelegramContainerIfPresent();
bindGlobalAdminEvents();

onAuthStateChanged(auth, async (user) => {
  const loginScreen = document.getElementById("admin-login-screen");
  const appShell = document.getElementById("admin-app-shell");

  if (user && user.uid === ADMIN_UID) {
    currentAdminUid = user.uid;
    document.getElementById("admin-uid-label").textContent = user.uid;
    loginScreen.classList.add("hidden");
    appShell.classList.remove("hidden");
    startAuthenticatedDataListeners();
  } else {
    if (user && user.uid !== ADMIN_UID) {
      await signOut(auth);
    }
    currentAdminUid = null;
    appShell.classList.add("hidden");
    loginScreen.classList.remove("hidden");
  }
});
// admin-settings.js — Platform, Rewards, Monetag Zone, Special Tasks & Announcements
import {
  db,
  ref,
  set,
  update,
  push,
  remove,
  onValue,
  serverTimestamp,
  logAdminAction
} from "./admin-firebase.js";

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function initAdminSettingsModule({ getAdminUid, showToast }) {
  const form = document.getElementById("admin-settings-form");
  const taskForm = document.getElementById("form-add-special-task");
  const tasksListEl = document.getElementById("admin-special-tasks-list");
  const annForm = document.getElementById("form-create-announcement");
  const annListEl = document.getElementById("admin-announcements-list");

  let specialTasks = [];

  // Load General, Rewards & Ads settings
  onValue(ref(db, "settings"), (snap) => {
    const val = snap.val() || {};
    const general = val.general || {};
    const rewards = val.rewards || {};
    const ads = val.ads || {};

    document.getElementById("set-conversion-rate").value = general.conversionRateBdtPer1000 ?? 10;
    document.getElementById("set-min-withdrawal").value = general.minWithdrawalCoins ?? 1000;
    document.getElementById("set-demo-mode").checked = general.demoMode !== false;
    document.getElementById("set-maintenance-mode").checked = Boolean(general.maintenanceMode);
    document.getElementById("set-maintenance-msg").value =
      general.maintenanceMessage || "CashOrbit Demo is temporarily paused.";

    document.getElementById("set-daily-bonus").value = rewards.dailyBonusCoins ?? 50;
    document.getElementById("set-referral-reward").value = rewards.referralRewardCoins ?? 100;
    document.getElementById("set-ad-reward").value = rewards.adWatchDemoCoins ?? 20;
    document.getElementById("set-ad-cooldown").value = rewards.adCooldownSeconds ?? 30;

    document.getElementById("set-monetag-zone").value = ads.monetagZoneId || "";
    document.getElementById("set-ads-enabled").checked = ads.adsEnabled !== false;
    document.getElementById("set-ad-sim-enabled").checked = ads.demoSimulationEnabled !== false;

    const rawTasks = general.specialTasks || [];
    specialTasks = Array.isArray(rawTasks) ? rawTasks : Object.values(rawTasks);
    renderSpecialTasks();
  });

  // Save General + Rewards + Ads settings
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      await update(ref(db, "settings"), {
        general: {
          appName: "CashOrbit",
          demoMode: document.getElementById("set-demo-mode").checked,
          maintenanceMode: document.getElementById("set-maintenance-mode").checked,
          maintenanceMessage: document.getElementById("set-maintenance-msg").value.trim(),
          conversionRateBdtPer1000: Number(document.getElementById("set-conversion-rate").value || 10),
          minWithdrawalCoins: Number(document.getElementById("set-min-withdrawal").value || 1000),
          specialTasks
        },
        rewards: {
          dailyBonusCoins: Number(document.getElementById("set-daily-bonus").value || 50),
          referralRewardCoins: Number(document.getElementById("set-referral-reward").value || 100),
          adWatchDemoCoins: Number(document.getElementById("set-ad-reward").value || 20),
          adCooldownSeconds: Number(document.getElementById("set-ad-cooldown").value || 30)
        },
        ads: {
          adsEnabled: document.getElementById("set-ads-enabled").checked,
          demoSimulationEnabled: document.getElementById("set-ad-sim-enabled").checked,
          monetagZoneId: document.getElementById("set-monetag-zone").value.trim()
        }
      });

      await logAdminAction(getAdminUid(), "SETTINGS_UPDATE", "settings", "Updated general, rewards & Monetag settings");
      showToast("Settings saved successfully.", "success");
    } catch (err) {
      console.error(err);
      showToast("Failed to save settings.", "error");
    }
  });

  // Special Demo Tasks CRUD
  function renderSpecialTasks() {
    if (!specialTasks.length) {
      tasksListEl.innerHTML = `<p class="muted-text">No special demo tasks added yet.</p>`;
      return;
    }

    tasksListEl.innerHTML = specialTasks
      .map((t, idx) => `
        <div class="list-card">
          <div>
            <strong>${escapeHtml(t.title)}</strong>
            <div class="muted-text">${escapeHtml(t.description)} &#8226; +${Number(t.reward || 0)} Demo Coins</div>
          </div>
          <div class="inline-row">
            <button class="btn btn-sm btn-glass btn-toggle-task" data-idx="${idx}" type="button">
              ${t.active !== false ? "Active" : "Paused"}
            </button>
            <button class="btn btn-sm btn-danger btn-del-task" data-idx="${idx}" type="button">Delete</button>
          </div>
        </div>
      `)
      .join("");

    tasksListEl.querySelectorAll(".btn-toggle-task").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const i = Number(btn.dataset.idx);
        specialTasks[i].active = specialTasks[i].active === false;
        await update(ref(db, "settings/general"), { specialTasks });
        showToast("Special task updated.", "success");
      });
    });

    tasksListEl.querySelectorAll(".btn-del-task").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const i = Number(btn.dataset.idx);
        specialTasks.splice(i, 1);
        await update(ref(db, "settings/general"), { specialTasks });
        showToast("Special task removed.", "success");
      });
    });
  }

  taskForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const title = document.getElementById("task-title-input").value.trim();
    const description = document.getElementById("task-desc-input").value.trim();
    const reward = Math.floor(Number(document.getElementById("task-reward-input").value));
    if (!title || !reward) return;

    specialTasks.push({
      id: `task_${Date.now()}`,
      title,
      description,
      reward,
      active: true
    });

    try {
      await update(ref(db, "settings/general"), { specialTasks });
      await logAdminAction(getAdminUid(), "SPECIAL_TASK_ADD", "settings", `Added task "${title}" (+${reward})`);
      taskForm.reset();
      showToast("Special demo task added.", "success");
    } catch {
      showToast("Could not add special task.", "error");
    }
  });

  // Announcements CRUD
  onValue(ref(db, "announcements"), (snap) => {
    const raw = snap.val() || {};
    const items = Object.values(raw).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

    annListEl.innerHTML = items.length
      ? items
          .map((a) => `
            <div class="list-card">
              <div>
                <strong>${escapeHtml(a.title)}</strong>
                <div class="muted-text">${escapeHtml(a.message)}</div>
              </div>
              <div class="inline-row">
                <button class="btn btn-sm btn-glass btn-toggle-ann" data-id="${escapeHtml(a.id)}" data-active="${a.active ? "1" : "0"}" type="button">
                  ${a.active ? "Visible" : "Hidden"}
                </button>
                <button class="btn btn-sm btn-danger btn-del-ann" data-id="${escapeHtml(a.id)}" type="button">Delete</button>
              </div>
            </div>
          `)
          .join("")
      : `<p class="muted-text">No announcements published yet.</p>`;

    annListEl.querySelectorAll(".btn-toggle-ann").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const nextActive = btn.dataset.active !== "1";
        await update(ref(db, `announcements/${btn.dataset.id}`), { active: nextActive });
      });
    });

    annListEl.querySelectorAll(".btn-del-ann").forEach((btn) => {
      btn.addEventListener("click", async () => {
        await remove(ref(db, `announcements/${btn.dataset.id}`));
        showToast("Announcement deleted.", "success");
      });
    });
  });

  annForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const title = document.getElementById("ann-title-input").value.trim();
    const message = document.getElementById("ann-msg-input").value.trim();
    if (!title || !message) return;

    try {
      const annRef = push(ref(db, "announcements"));
      await set(annRef, {
        id: annRef.key,
        title,
        message,
        active: true,
        createdBy: getAdminUid(),
        createdAt: serverTimestamp()
      });
      await logAdminAction(getAdminUid(), "ANNOUNCEMENT_CREATE", annRef.key, title);
      annForm.reset();
      showToast("Announcement published.", "success");
    } catch {
      showToast("Failed to publish announcement.", "error");
    }
  });
}
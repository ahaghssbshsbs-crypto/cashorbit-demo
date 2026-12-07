// admin-leaderboard.js — Admin Leaderboard Configuration & Demo Reset Tools
import { db, ref, set, remove, onValue, logAdminAction } from "./admin-firebase.js";

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function initAdminLeaderboardModule({ getAdminUid, showToast, askConfirm }) {
  const form = document.getElementById("admin-lb-settings-form");
  const previewList = document.getElementById("admin-lb-preview-list");

  onValue(ref(db, "settings/leaderboard"), (snap) => {
    const val = snap.val() || {};
    document.getElementById("lb-enabled").checked = val.enabled !== false;
    document.getElementById("lb-default-cat").value = val.defaultCategory || "coinsEarned";
    document.getElementById("lb-display-limit").value = val.displayLimit ?? 20;
    document.getElementById("lb-reset-label").value = val.resetPeriodLabel || "Demo Rolling";
  });

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      await set(ref(db, "settings/leaderboard"), {
        enabled: document.getElementById("lb-enabled").checked,
        defaultCategory: document.getElementById("lb-default-cat").value,
        displayLimit: Math.min(100, Math.max(3, Number(document.getElementById("lb-display-limit").value || 20))),
        resetPeriodLabel: document.getElementById("lb-reset-label").value.trim() || "Demo Rolling"
      });
      await logAdminAction(getAdminUid(), "LEADERBOARD_SETTINGS", "settings/leaderboard", "Updated leaderboard config");
      showToast("Leaderboard settings saved.", "success");
    } catch {
      showToast("Failed to save leaderboard settings.", "error");
    }
  });

  document.querySelectorAll(".btn-reset-lb").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const period = btn.dataset.period;
      const ok = await askConfirm(
        "Reset Demo Leaderboard",
        `Clear all entries in /leaderboard/${period}? (This only clears the demo ranking board, not user wallets.)`
      );
      if (!ok) return;

      try {
        await remove(ref(db, `leaderboard/${period}`));
        await logAdminAction(getAdminUid(), "LEADERBOARD_RESET", period, `Cleared leaderboard/${period}`);
        showToast(`Demo leaderboard (${period}) reset.`, "success");
      } catch {
        showToast("Failed to reset leaderboard.", "error");
      }
    });
  });

  onValue(ref(db, "leaderboard/allTime"), (snap) => {
    const rows = Object.values(snap.val() || {})
      .sort((a, b) => Number(b.coinsEarned || 0) - Number(a.coinsEarned || 0))
      .slice(0, 15);

    previewList.innerHTML = rows.length
      ? rows
          .map((r, i) => `
            <div class="list-card">
              <div>
                <strong>#${i + 1} ${escapeHtml(r.displayName || "Explorer")}</strong>
                <div class="muted-text">Refs: ${Number(r.referralsCount || 0)} &#8226; Tasks: ${Number(r.tasksCompleted || 0)}</div>
              </div>
              <strong class="accent-gold">${Number(r.coinsEarned || 0).toLocaleString()} Coins</strong>
            </div>
          `)
          .join("")
      : `<p class="muted-text">No leaderboard records yet.</p>`;
  });
}
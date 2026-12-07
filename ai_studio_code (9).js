// admin-users.js — Admin User Management & Demo Coin Management
import {
  db,
  ref,
  get,
  set,
  update,
  push,
  runTransaction,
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

export function initAdminUsersModule({ getAdminUid, getUsersMap, showToast, askConfirm }) {
  const searchInput = document.getElementById("user-search-input");
  const listEl = document.getElementById("admin-users-list");

  const modal = document.getElementById("modal-admin-user");
  const statusSelect = document.getElementById("select-user-status");
  const saveStatusBtn = document.getElementById("btn-save-user-status");

  const coinTypeEl = document.getElementById("coin-action-type");
  const coinAmountEl = document.getElementById("coin-action-amount");
  const coinNoteEl = document.getElementById("coin-action-note");
  const applyCoinBtn = document.getElementById("btn-apply-coin-action");
  const txListEl = document.getElementById("modal-user-transactions");

  let selectedUid = null;

  function renderList() {
    const users = Object.entries(getUsersMap() || {}).map(([uid, data]) => ({ uid, ...data }));
    const q = searchInput.value.trim().toLowerCase();

    const filtered = users.filter((u) => {
      const name = String(u.profile?.displayName || "").toLowerCase();
      return !q || name.includes(q) || u.uid.toLowerCase().includes(q);
    });

    if (!filtered.length) {
      listEl.innerHTML = `<p class="muted-text">No matching demo users found.</p>`;
      return;
    }

    listEl.innerHTML = filtered
      .map((u) => {
        const status = u.profile?.status || "active";
        const badgeCls = status === "suspended" ? "status-pill status-suspended" : "status-pill status-active";
        return `
          <div class="list-card">
            <div>
              <strong>${escapeHtml(u.profile?.displayName || "Demo Explorer")}</strong>
              <div class="muted-text">UID: <code>${escapeHtml(u.uid)}</code></div>
              <div class="muted-text">
                Demo Balance: <strong class="accent-gold">${Number(u.demoWallet?.balance || 0).toLocaleString()}</strong>
                &bull; Refs: ${Number(u.stats?.successfulReferrals || 0)}
              </div>
            </div>
            <div class="inline-row">
              <span class="${badgeCls}">${escapeHtml(status)}</span>
              <button class="btn btn-sm btn-primary btn-manage-user" data-uid="${escapeHtml(u.uid)}" type="button">Manage</button>
            </div>
          </div>
        `;
      })
      .join("");

    listEl.querySelectorAll(".btn-manage-user").forEach((btn) => {
      btn.addEventListener("click", () => openUserModal(btn.dataset.uid));
    });
  }

  async function openUserModal(uid) {
    selectedUid = uid;
    const u = getUsersMap()[uid];
    if (!u) return;

    document.getElementById("modal-user-name").textContent = u.profile?.displayName || "Demo Explorer";
    document.getElementById("modal-user-uid").textContent = uid;
    document.getElementById("modal-user-tg").textContent = u.profile?.telegramId || "N/A";
    document.getElementById("modal-user-status").textContent = u.profile?.status || "active";
    document.getElementById("modal-user-balance").textContent = `${Number(u.demoWallet?.balance || 0).toLocaleString()} DEMO COINS`;
    document.getElementById("modal-user-referrals").textContent = `${Number(u.stats?.successfulReferrals || 0)} (Code: ${u.referral?.code || "--"})`;
    statusSelect.value = u.profile?.status || "active";

    coinAmountEl.value = "";
    coinNoteEl.value = "";
    modal.classList.remove("hidden");

    txListEl.innerHTML = `<p class="muted-text">Loading demo transactions...</p>`;
    try {
      const snap = await get(ref(db, `transactions/${uid}`));
      const raw = snap.val() || {};
      const items = Object.values(raw).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)).slice(0, 15);
      txListEl.innerHTML = items.length
        ? items
            .map((t) => `
              <div class="list-card">
                <div>
                  <strong>${escapeHtml(t.description || t.type)}</strong>
                  <div class="muted-text">${escapeHtml(t.note || "DEMO")}</div>
                </div>
                <strong class="${Number(t.amount) >= 0 ? "accent-success" : "accent-gold"}">
                  ${Number(t.amount) >= 0 ? "+" : ""}${Number(t.amount || 0).toLocaleString()}
                </strong>
              </div>
            `)
            .join("")
        : `<p class="muted-text">No transactions found.</p>`;
    } catch {
      txListEl.innerHTML = `<p class="error-text">Failed to load transactions.</p>`;
    }
  }

  saveStatusBtn.addEventListener("click", async () => {
    if (!selectedUid) return;
    const newStatus = statusSelect.value;
    const ok = await askConfirm(
      "Update Demo Account Status",
      `Set demo account ${selectedUid} status to "${newStatus}"?`
    );
    if (!ok) return;

    try {
      await update(ref(db, `users/${selectedUid}/profile`), { status: newStatus });
      await logAdminAction(getAdminUid(), "USER_STATUS_CHANGE", selectedUid, `Status -> ${newStatus}`);
      document.getElementById("modal-user-status").textContent = newStatus;
      showToast(`User status updated to ${newStatus}.`, "success");
    } catch (err) {
      console.error(err);
      showToast("Failed to update user status.", "error");
    }
  });

  applyCoinBtn.addEventListener("click", async () => {
    if (!selectedUid) return;
    const actionType = coinTypeEl.value;
    const amount = Math.floor(Number(coinAmountEl.value));
    const note = coinNoteEl.value.trim() || "Admin Demo Adjustment";

    if (!Number.isFinite(amount) || amount < 0 || (actionType !== "set" && amount === 0)) {
      showToast("Enter a valid non-negative Demo Coin amount.", "error");
      return;
    }

    const ok = await askConfirm(
      "Confirm Demo Balance Change",
      `Are you sure you want to ${actionType.toUpperCase()} ${amount.toLocaleString()} DEMO COINS for UID ${selectedUid}? (DEMO ONLY)`
    );
    if (!ok) return;

    try {
      let delta = 0;
      let newBalance = 0;
      await runTransaction(ref(db, `users/${selectedUid}/demoWallet`), (w) => {
        if (!w) return w;
        const oldBal = Number(w.balance || 0);
        if (actionType === "add") {
          newBalance = oldBal + amount;
          delta = amount;
          w.totalEarned = Number(w.totalEarned || 0) + amount;
        } else if (actionType === "deduct") {
          newBalance = Math.max(0, oldBal - amount);
          delta = newBalance - oldBal;
        } else {
          newBalance = amount;
          delta = newBalance - oldBal;
        }
        w.balance = newBalance;
        return w;
      });

      const txRef = push(ref(db, `transactions/${selectedUid}`));
      await set(txRef, {
        id: txRef.key,
        type: "admin_adjust",
        amount: delta,
        description: `Admin Demo Adjustment (${actionType})`,
        note: `${note} [DEMO]`,
        status: "demo_completed",
        createdAt: serverTimestamp()
      });

      await logAdminAction(
        getAdminUid(),
        "DEMO_COIN_ADJUST",
        selectedUid,
        `${actionType} ${amount} (delta ${delta}) -> new balance ${newBalance} | Note: ${note}`
      );

      document.getElementById("modal-user-balance").textContent = `${newBalance.toLocaleString()} DEMO COINS`;
      coinAmountEl.value = "";
      showToast("Demo coin balance updated.", "success");
      openUserModal(selectedUid);
    } catch (err) {
      console.error(err);
      showToast("Failed to modify demo balance.", "error");
    }
  });

  searchInput.addEventListener("input", renderList);

  return { renderList };
}
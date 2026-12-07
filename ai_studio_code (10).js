// admin-withdrawals.js — Admin Demo Withdrawal Management
import {
  db,
  ref,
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

function getStatusClass(status) {
  const s = String(status || "").toLowerCase();
  if (s.includes("approved")) return "status-pill status-approved";
  if (s.includes("rejected") || s.includes("cancelled")) return "status-pill status-rejected";
  return "status-pill status-pending";
}

export function initAdminWithdrawalsModule({ getAdminUid, getWithdrawalsList, showToast, askConfirm }) {
  const filterSelect = document.getElementById("withdrawal-filter-status");
  const listEl = document.getElementById("admin-withdrawals-list");
  const dashboardRecentEl = document.getElementById("dashboard-recent-withdrawals");

  const modal = document.getElementById("modal-admin-withdrawal");
  const noteInput = document.getElementById("w-modal-note");
  const btnApprove = document.getElementById("btn-w-approve");
  const btnReject = document.getElementById("btn-w-reject");
  const btnCancel = document.getElementById("btn-w-cancel");

  let selectedItem = null;

  function renderList() {
    const allItems = getWithdrawalsList() || [];
    const filterVal = filterSelect.value;

    // Dashboard recent pending preview
    const pendingTop = allItems.filter((w) => w.status === "Pending").slice(0, 5);
    dashboardRecentEl.innerHTML = pendingTop.length
      ? pendingTop
          .map((w) => `
            <div class="list-card">
              <div>
                <strong>${escapeHtml(w.displayName || w.uid)}</strong>
                <div class="muted-text">${escapeHtml(w.method)} &#8226; ${escapeHtml(w.accountNumber)}</div>
              </div>
              <div class="inline-row">
                <strong class="accent-gold">${Number(w.coinsAmount || 0).toLocaleString()}</strong>
                <button class="btn btn-sm btn-glass btn-open-w" data-uid="${escapeHtml(w.uid)}" data-id="${escapeHtml(w.id)}" type="button">Review</button>
              </div>
            </div>
          `)
          .join("")
      : `<p class="muted-text">No pending demo requests.</p>`;

    const filtered = filterVal === "All" ? allItems : allItems.filter((w) => w.status === filterVal);

    if (!filtered.length) {
      listEl.innerHTML = `<p class="muted-text">No demo withdrawal requests match this filter.</p>`;
    } else {
      listEl.innerHTML = filtered
        .map((w) => `
          <div class="list-card">
            <div>
              <strong>${escapeHtml(w.displayName || "Demo User")} <span class="badge-demo">DEMO</span></strong>
              <div class="muted-text">UID: <code>${escapeHtml(w.uid)}</code></div>
              <div class="muted-text">
                ${escapeHtml(w.method)} &#8226; <code>${escapeHtml(w.accountNumber)}</code>
                &#8226; Illustrative: ৳${Number(w.estimatedBdt || 0).toFixed(2)}
              </div>
            </div>
            <div class="inline-row">
              <strong class="accent-gold">${Number(w.coinsAmount || 0).toLocaleString()} Coins</strong>
              <span class="${getStatusClass(w.status)}">${escapeHtml(w.status)}</span>
              <button class="btn btn-sm btn-primary btn-open-w" data-uid="${escapeHtml(w.uid)}" data-id="${escapeHtml(w.id)}" type="button">Manage</button>
            </div>
          </div>
        `)
        .join("");
    }

    document.querySelectorAll(".btn-open-w").forEach((btn) => {
      btn.addEventListener("click", () => {
        const found = allItems.find((x) => x.uid === btn.dataset.uid && x.id === btn.dataset.id);
        if (found) openModal(found);
      });
    });
  }

  function openModal(item) {
    selectedItem = item;
    document.getElementById("w-modal-user").textContent = `${item.displayName || "Demo User"} (${item.uid})`;
    document.getElementById("w-modal-method").textContent = item.method;
    document.getElementById("w-modal-account").textContent = item.accountNumber;
    document.getElementById("w-modal-amount").textContent = `${Number(item.coinsAmount || 0).toLocaleString()} Demo Coins`;
    document.getElementById("w-modal-bdt").textContent = `৳${Number(item.estimatedBdt || 0).toFixed(2)} (Illustrative)`;
    document.getElementById("w-modal-status").textContent = item.status;
    noteInput.value = item.adminNote || "";

    const isFinal = item.status !== "Pending";
    btnApprove.disabled = isFinal;
    btnReject.disabled = isFinal;
    btnCancel.disabled = isFinal;

    modal.classList.remove("hidden");
  }

  async function processWithdrawal(newStatus, refundCoins = false) {
    if (!selectedItem || selectedItem.status !== "Pending") return;
    const note = noteInput.value.trim();

    const ok = await askConfirm(
      `Mark Request as ${newStatus}?`,
      refundCoins
        ? `Reject this demo request and refund ${Number(selectedItem.coinsAmount).toLocaleString()} Demo Coins back to the user?`
        : `Set demo withdrawal status to "${newStatus}"? (DEMO ONLY — no real payment is sent.)`
    );
    if (!ok) return;

    try {
      const { uid, id, coinsAmount } = selectedItem;
      await update(ref(db, `withdrawals/${uid}/${id}`), {
        status: newStatus,
        adminNote: note,
        updatedAt: serverTimestamp()
      });

      if (refundCoins && Number(coinsAmount) > 0) {
        await runTransaction(ref(db, `users/${uid}/demoWallet`), (w) => {
          if (!w) return w;
          w.balance = Number(w.balance || 0) + Number(coinsAmount);
          w.totalWithdrawn = Math.max(0, Number(w.totalWithdrawn || 0) - Number(coinsAmount));
          return w;
        });

        const txRef = push(ref(db, `transactions/${uid}`));
        await set(txRef, {
          id: txRef.key,
          type: "withdrawal_refund_demo",
          amount: Number(coinsAmount),
          description: `Demo Withdrawal Refund (${newStatus})`,
          note: note || "DEMO COINS REFUNDED",
          status: "demo_completed",
          createdAt: serverTimestamp()
        });
      }

      const notifRef = push(ref(db, `users/${uid}/notifications`));
      await set(notifRef, {
        id: notifRef.key,
        type: "withdrawal",
        title: `Demo Withdrawal: ${newStatus}`,
        message: `Your demo request (${Number(coinsAmount).toLocaleString()} coins) is now ${newStatus}.${note ? ` Note: ${note}` : ""}`,
        read: false,
        createdAt: serverTimestamp()
      });

      await logAdminAction(
        getAdminUid(),
        "WITHDRAWAL_STATUS_UPDATE",
        uid,
        `Withdrawal ${id} -> ${newStatus}${refundCoins ? " (Refunded Demo Coins)" : ""}`
      );

      modal.classList.add("hidden");
      showToast(`Demo request marked ${newStatus}.`, "success");
    } catch (err) {
      console.error(err);
      showToast("Failed to update demo withdrawal.", "error");
    }
  }

  btnApprove.addEventListener("click", () => processWithdrawal("Approved (Demo)", false));
  btnReject.addEventListener("click", () => processWithdrawal("Rejected", true));
  btnCancel.addEventListener("click", () => processWithdrawal("Cancelled", true));
  filterSelect.addEventListener("change", renderList);

  return { renderList };
}
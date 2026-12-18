const snapshot = document.getElementById("quota-snapshot");
const refreshLink = document.getElementById("refresh-quotas");
const refreshError = document.getElementById("quota-refresh-error");
let refreshing = false;

async function refreshQuotas() {
  if (refreshing) return;
  refreshing = true;
  snapshot.setAttribute("aria-busy", "true");

  try {
    const response = await fetch(snapshot.dataset.refreshUrl, {
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) throw new Error(`Quota refresh returned ${response.status}`);
    snapshot.innerHTML = await response.text();
    refreshError.hidden = true;
  } catch {
    refreshError.hidden = false;
  } finally {
    refreshing = false;
    snapshot.removeAttribute("aria-busy");
  }
}

refreshLink.addEventListener("click", (event) => {
  if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  void refreshQuotas();
});
window.setInterval(refreshQuotas, 120000);

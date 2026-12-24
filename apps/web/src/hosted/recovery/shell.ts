let prepared: Promise<boolean> | null = null;
export function prepareOfflineShell() {
  if (prepared) return prepared;
  prepared = (async () => {
    if (!isSecureContext || !("serviceWorker" in navigator) || !navigator.onLine) return false;
    const workers = navigator.serviceWorker;
    await workers.register("/archie-recovery-sw.js", { scope: "/" });
    if (!workers.controller) {
      await new Promise<void>((resolve) => {
        const finish = () => {
          window.clearTimeout(timer);
          workers.removeEventListener("controllerchange", finish);
          resolve();
        };
        const timer = window.setTimeout(finish, 3000);
        workers.addEventListener("controllerchange", finish);
        if (workers.controller) finish();
      });
    }
    const worker = workers.controller;
    if (!worker) return false;
    const channel = new MessageChannel();
    const ready = await new Promise<boolean>((resolve) => {
      const timer = window.setTimeout(() => {
        channel.port1.close();
        resolve(false);
      }, 8000);
      channel.port1.onmessage = (event) => {
        window.clearTimeout(timer);
        channel.port1.close();
        resolve(event.data === true && workers.controller === worker);
      };
      worker.postMessage("archie-prime-v1", [channel.port2]);
    });
    if (ready) void navigator.storage?.persist?.().catch(() => {});
    return ready;
  })()
    .catch(() => false)
    .finally(() => {
      // Deduplicate concurrent preparations, not future build checks.
      prepared = null;
    });
  return prepared;
}

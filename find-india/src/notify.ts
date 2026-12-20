// Web notifications. While the page is open (or installed to the home screen) these fire
// on the lock screen too. A true background alarm needs the native app build.
export async function ensurePermission(): Promise<boolean> {
  if (!("Notification" in window)) return false;
  if (Notification.permission === "granted") return true;
  if (Notification.permission === "denied") return false;
  return (await Notification.requestPermission()) === "granted";
}

export async function notify(title: string, body: string, opts: { tag: string; silent?: boolean; sticky?: boolean } ) {
  if (!("Notification" in window) || Notification.permission !== "granted") return;
  const options: NotificationOptions & { renotify?: boolean } = {
    body,
    tag: opts.tag,
    silent: opts.silent,
    requireInteraction: opts.sticky,
    icon: "./icon.svg",
  };
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    if (reg) await reg.showNotification(title, options);
    else new Notification(title, options);
  } catch {
    /* some browsers (iOS Safari tab) refuse page notifications */
  }
  if (!opts.silent) navigator.vibrate?.([200, 100, 200]);
}

export async function clearNotification(tag: string) {
  const reg = await navigator.serviceWorker?.getRegistration();
  (await reg?.getNotifications({ tag }))?.forEach((n) => n.close());
}

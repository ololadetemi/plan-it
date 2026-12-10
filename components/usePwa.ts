"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/client";

function keyToBytes(b64: string) {
  const pad = "=".repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

export type Pwa = {
  pushSupported: boolean; subscribed: boolean; canInstall: boolean;
  ready: boolean;      // subscription state has been checked on this device
  standalone: boolean; // running as the installed (Home Screen) app
  ios: boolean;
  blocked: boolean;    // the person said no to notifications for this site
  toggleNotifications: () => Promise<string>; install: () => Promise<string>;
};

/** Registers the service worker, tracks the push subscription and the browser install prompt. */
export function usePwa(): Pwa {
  const [subscribed, setSubscribed] = useState(false);
  const [pushSupported, setPushSupported] = useState(false);
  const [canInstall, setCanInstall] = useState(false);
  const [ready, setReady] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const deferred = useRef<any>(null);
  // iPads report themselves as a Mac, so also treat a touch-screen "Mac" as iOS.
  const ios = typeof navigator !== "undefined" && (/iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));
  const standalone = typeof window !== "undefined" && (window.matchMedia("(display-mode: standalone)").matches || (navigator as any).standalone === true);

  useEffect(() => {
    const supported = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
    setPushSupported(supported || ios);
    if ("Notification" in window) setBlocked(Notification.permission === "denied");
    if (!supported || !("serviceWorker" in navigator)) setReady(true);
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" })
        .then(async (reg) => {
          if (!supported) return;
          const sub = await reg.pushManager.getSubscription();
          setSubscribed(!!sub && Notification.permission === "granted");
          setReady(true);
          // Keep the server's copy fresh in case it was dropped.
          if (sub && Notification.permission === "granted") api("/api/push/subscribe", "POST", { subscription: sub.toJSON() }).catch(() => {});
        })
        .catch(() => setReady(true));
    }
    const onPrompt = (e: Event) => { e.preventDefault(); deferred.current = e; setCanInstall(true); };
    const onInstalled = () => { deferred.current = null; setCanInstall(false); };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    // Offer "Install app" whenever Plan-it is open in a browser tab; install() explains the steps when the browser has no install prompt.
    if (!standalone) setCanInstall(true);
    return () => { window.removeEventListener("beforeinstallprompt", onPrompt); window.removeEventListener("appinstalled", onInstalled); };
  }, [ios, standalone]);

  const toggleNotifications = useCallback(async () => {
    // Notifications are set up from the home screen app only (turning them off still works anywhere).
    if (!standalone && !subscribed) return ios
      ? "First add Plan-it to your Home Screen (Share, then Add to Home Screen). Then open it from there and turn notifications on."
      : "First add Plan-it to your home screen (Install app in this menu). Then open it from there and turn notifications on.";
    if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return "This browser cannot receive notifications. Open Plan-it in Chrome, Edge or Firefox, or install it to your Home Screen, then try again.";
    const reg = await navigator.serviceWorker.ready;
    const existing = await reg.pushManager.getSubscription();
    if (existing) {
      await api("/api/push/unsubscribe", "POST", { endpoint: existing.endpoint }).catch(() => {});
      await existing.unsubscribe();
      setSubscribed(false);
      return "Notifications are off on this device.";
    }
    const key = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
    if (!key) return "Notifications are not set up on the server yet.";
    const perm = await Notification.requestPermission();
    if (perm === "denied") setBlocked(true);
    if (perm !== "granted") return "Notifications are blocked. Allow them for this site in your browser settings, then try again.";
    const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyToBytes(key) as BufferSource });
    await api("/api/push/subscribe", "POST", { subscription: sub.toJSON() });
    setSubscribed(true);
    await api("/api/push/test", "POST").catch(() => {});
    return "Notifications are on. A test is on its way.";
  }, [ios, standalone, subscribed]);

  const install = useCallback(async () => {
    if (deferred.current) {
      deferred.current.prompt();
      const r = await deferred.current.userChoice;
      deferred.current = null;
      if (r.outcome === "accepted") { setCanInstall(false); return "Plan-it is installing."; }
      return "Install cancelled.";
    }
    if (ios) return "To install: tap Share (the square with an arrow), then Add to Home Screen.";
    return "To install: open your browser menu (⋮ or ⋯) and choose Install app or Add to Home screen.";
  }, [ios]);

  return { pushSupported, subscribed, canInstall, ready, standalone, ios, blocked, toggleNotifications, install };
}

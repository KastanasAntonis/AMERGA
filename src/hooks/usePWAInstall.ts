import { useCallback, useEffect, useRef, useState } from "react";
import { registerSW } from "virtual:pwa-register";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIOS, setIsIOS] = useState(false);
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const registrationRef = useRef<ServiceWorkerRegistration | null>(null);
  const updateSwRef = useRef<((reloadPage?: boolean) => Promise<void>) | null>(null);

  useEffect(() => {
    const isStandalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    setIsInstalled(isStandalone);

    const userAgent = window.navigator.userAgent.toLowerCase();
    setIsIOS(/iphone|ipad|ipod/.test(userAgent));

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
    window.addEventListener("appinstalled", handleAppInstalled);

    try {
      const updateSW = registerSW({
        immediate: true,
        onNeedRefresh() {
          setUpdateAvailable(true);
        },
        onRegisteredSW(_swUrl, registration) {
          if (registration) {
            registrationRef.current = registration;
          }
        },
      });
      updateSwRef.current = updateSW;
    } catch {
      // Ignore SW registration error in restricted preview environments
    }

    return () => {
      window.removeEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
      window.removeEventListener("appinstalled", handleAppInstalled);
    };
  }, []);

  const install = useCallback(async () => {
    if (!deferredPrompt) return false;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === "accepted") {
      setIsInstalled(true);
      setDeferredPrompt(null);
      return true;
    }
    return false;
  }, [deferredPrompt]);

  const checkForUpdates = useCallback(async (): Promise<"updated" | "latest" | "offline"> => {
    if (!navigator.onLine) return "offline";
    setCheckingUpdate(true);
    try {
      let hasNewVersion = false;

      // 1. Check live server HTML bundle hash directly (works even with autoUpdate + skipWaiting)
      const currentScript = Array.from(document.querySelectorAll<HTMLScriptElement>("script[src]"))
        .map((s) => s.getAttribute("src") || "")
        .find((src) => src.includes("/assets/index-"));

      try {
        const res = await fetch(`/?_update=${Date.now()}`, { cache: "no-store" });
        if (res.ok) {
          const html = await res.text();
          const match = html.match(/\/assets\/index-[^"']+\.js/);
          if (match && currentScript && !currentScript.endsWith(match[0])) {
            hasNewVersion = true;
          }
        }
      } catch {
        // Ignore HTML probe errors and rely on ServiceWorker registration check
      }

      // 2. Ask the Service Worker to fetch any updated sw.js & assets
      const reg =
        registrationRef.current ||
        ("serviceWorker" in navigator
          ? await navigator.serviceWorker.getRegistration()
          : undefined);

      if (reg) {
        registrationRef.current = reg;
        await reg.update();
        if (reg.waiting || reg.installing) {
          hasNewVersion = true;
        }
      }

      if (hasNewVersion) {
        setUpdateAvailable(true);
        return "updated";
      }
      return "latest";
    } catch {
      return "offline";
    } finally {
      setCheckingUpdate(false);
    }
  }, []);

  const applyUpdate = useCallback(async () => {
    try {
      if (updateSwRef.current) {
        await updateSwRef.current(true);
      }
      if ("caches" in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map((k) => caches.delete(k)));
      }
      if ("serviceWorker" in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map((r) => r.update().catch(() => undefined)));
      }
    } catch {
      // Fall through to hard reload
    }
    window.location.reload();
  }, []);

  return {
    isInstallable: !!deferredPrompt,
    isInstalled,
    isIOS,
    install,
    updateAvailable,
    checkingUpdate,
    checkForUpdates,
    applyUpdate,
  };
}

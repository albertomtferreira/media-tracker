"use client";

import { deleteDoc, doc, getDoc, setDoc, updateDoc } from "firebase/firestore";
import { db, handleFirestoreError, OperationType } from "./firebase-client";
import { VAPID_PUBLIC_KEY } from "./vapid-public";

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export function isPushSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  );
}

export function isIosDevice(): boolean {
  if (typeof navigator === "undefined") return false;
  return /iPad|iPhone|iPod/.test(navigator.userAgent);
}

export function isStandalonePwa(): boolean {
  if (typeof window === "undefined") return false;
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true
  );
}

export function detectDeviceLabel(): string {
  if (typeof navigator === "undefined") return "Web Browser";
  const ua = navigator.userAgent;
  const os = /iPhone|iPad|iPod/.test(ua)
    ? "iOS"
    : /Android/.test(ua)
    ? "Android"
    : /Mac OS X/.test(ua)
    ? "macOS"
    : /Windows/.test(ua)
    ? "Windows"
    : /Linux/.test(ua)
    ? "Linux"
    : "Device";

  const browser = /Edg\//.test(ua)
    ? "Edge"
    : /Firefox\//.test(ua)
    ? "Firefox"
    : /Chrome\//.test(ua)
    ? "Chrome"
    : /Safari\//.test(ua)
    ? "Safari"
    : "Browser";

  return `${browser}${isStandalonePwa() ? " PWA" : ""} on ${os}`.slice(0, 80);
}

async function endpointHash(endpoint: string): Promise<string> {
  const encoded = new TextEncoder().encode(endpoint);
  const digest = await crypto.subtle.digest("SHA-256", encoded);
  return Array.from(new Uint8Array(digest))
    .slice(0, 10)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export async function getCurrentPushEndpoint(): Promise<string | null> {
  if (!isPushSupported()) return null;
  try {
    const reg = await navigator.serviceWorker.getRegistration("/sw.js");
    if (!reg) return null;
    const sub = await reg.pushManager.getSubscription();
    return sub?.endpoint || null;
  } catch {
    return null;
  }
}

export async function subscribeCurrentDevice(
  uid: string
): Promise<{ ok: boolean; error?: string; subId?: string }> {
  if (!isPushSupported()) {
    return {
      ok: false,
      error: isIosDevice()
        ? "On iPhone/iPad, tap Share → Add to Home Screen first to enable Push Notifications."
        : "Push notifications are not supported in this browser.",
    };
  }

  const permission = await Notification.requestPermission();
  if (permission !== "granted") {
    return {
      ok: false,
      error: "Notification permission was denied in your browser settings.",
    };
  }

  const registration = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
  await navigator.serviceWorker.ready;

  let subscription = await registration.pushManager.getSubscription();
  if (!subscription) {
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY),
    });
  }

  const json = subscription.toJSON();
  const endpoint = json.endpoint || subscription.endpoint;
  const p256dh = json.keys?.p256dh;
  const auth = json.keys?.auth;
  if (!endpoint || !p256dh || !auth) {
    return { ok: false, error: "Browser did not return valid Web Push keys." };
  }

  const hash = await endpointHash(endpoint);
  const subId = `${uid}_${hash}`;
  const path = `pushSubscriptions/${subId}`;
  const ref = doc(db, "pushSubscriptions", subId);
  const now = new Date().toISOString();

  try {
    const existing = await getDoc(ref);
    if (existing.exists()) {
      await updateDoc(ref, {
        keys: { p256dh, auth },
        deviceLabel: detectDeviceLabel(),
        updatedAt: now,
      });
    } else {
      await setDoc(ref, {
        ownerId: uid,
        endpoint,
        keys: { p256dh, auth },
        deviceLabel: detectDeviceLabel(),
        createdAt: now,
        updatedAt: now,
      });
    }
    return { ok: true, subId };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function unsubscribeCurrentDevice(uid: string): Promise<void> {
  if (!isPushSupported()) return;
  const reg = await navigator.serviceWorker.getRegistration("/sw.js");
  const sub = await reg?.pushManager.getSubscription();
  if (sub) {
    const hash = await endpointHash(sub.endpoint);
    const subId = `${uid}_${hash}`;
    await sub.unsubscribe().catch(() => {});
    try {
      await deleteDoc(doc(db, "pushSubscriptions", subId));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `pushSubscriptions/${subId}`);
    }
  }
}

export async function removePushSubscriptionDoc(subId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, "pushSubscriptions", subId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `pushSubscriptions/${subId}`);
  }
}

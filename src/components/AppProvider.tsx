"use client";

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import {
  EmailAuthProvider,
  GoogleAuthProvider,
  isSignInWithEmailLink,
  linkWithCredential,
  linkWithPopup,
  onAuthStateChanged,
  sendSignInLinkToEmail,
  signInWithEmailLink,
  signInWithPopup,
  signOut as firebaseSignOut,
  type User,
} from "firebase/auth";
import {
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  where,
  type Unsubscribe,
} from "firebase/firestore";
import { auth, db, handleFirestoreError, OperationType } from "@/lib/firebase-client";
import { updateUserPreferences } from "@/lib/firestore-actions";
import {
  DEFAULT_LOCALE,
  normalizeLocale,
  translate,
  type I18nKey,
} from "@/lib/i18n";
import type {
  ActivityEvent,
  AppLocale,
  AppNotification,
  Circle,
  CircleMemberSummary,
  FollowedPerson,
  MediaEntry,
  PushSubscriptionDoc,
  SharedList,
  UserProfile,
} from "@/lib/types";

interface AppContextValue {
  firebaseUser: User | null;
  authLoading: boolean;
  profile: UserProfile | null;
  needsInvite: boolean;
  circles: Circle[];
  activeCircleId: string | null;
  activeCircle: Circle | null;
  isActiveCircleAdmin: boolean;
  setActiveCircleId: (circleId: string) => void;
  circleMembers: CircleMemberSummary[];
  myEntries: MediaEntry[];
  followedPeople: FollowedPerson[];
  sharedLists: SharedList[];
  recentActivity: ActivityEvent[];
  notifications: AppNotification[];
  unreadCount: number;
  pushSubscriptions: PushSubscriptionDoc[];
  theme: "dark" | "light";
  toggleTheme: () => void;
  locale: AppLocale;
  setLocale: (next: AppLocale) => void;
  t: (key: I18nKey, params?: Record<string, string | number>) => string;
  isOnline: boolean;
  signInError: string | null;
  isEmbeddedPreview: boolean;
  standaloneUrl: string;
  signInModalOpen: boolean;
  openSignInModal: () => void;
  closeSignInModal: () => void;
  pendingEmailLinkConfirmation: boolean;
  emailLinkMode: "signin" | "link";
  linkedProviders: string[];
  onboardingOpen: boolean;
  openOnboarding: () => void;
  closeOnboarding: () => void;
  signInWithGoogle: () => Promise<User | null>;
  sendEmailSignInLink: (
    email: string,
    redirectPath?: string
  ) => Promise<{ ok: boolean; error?: string }>;
  completeEmailSignInLink: (
    emailOverride?: string
  ) => Promise<{ ok: boolean; error?: string }>;
  linkGoogleAccount: () => Promise<{ ok: boolean; error?: string }>;
  sendEmailLinkForAccountLinking: (
    email: string
  ) => Promise<{ ok: boolean; error?: string }>;
  signOut: () => Promise<void>;
  refreshMembership: () => Promise<void>;
  redeemInviteCode: (
    code: string
  ) => Promise<{ ok: boolean; circleId?: string; circleName?: string; error?: string }>;
  getIdToken: () => Promise<string | null>;
}

const ACTIVE_CIRCLE_STORAGE_KEY = "mt-active-circle";
const EMAIL_LINK_STORAGE_KEY = "mt-email-signin";
const LOCALE_STORAGE_KEY = "mt-locale";
const OFFLINE_CACHE_PREFIX = "mt-offline-cache:";

interface OfflineSnapshot {
  savedAt: string;
  profile: UserProfile | null;
  circles: Circle[];
  myEntries: MediaEntry[];
  followedPeople: FollowedPerson[];
  sharedLists: SharedList[];
}

function readOfflineSnapshot(uid: string): OfflineSnapshot | null {
  try {
    const raw = window.localStorage.getItem(`${OFFLINE_CACHE_PREFIX}${uid}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<OfflineSnapshot>;
    if (!parsed || typeof parsed !== "object") return null;
    return {
      savedAt: typeof parsed.savedAt === "string" ? parsed.savedAt : "",
      profile: parsed.profile ?? null,
      circles: Array.isArray(parsed.circles) ? parsed.circles : [],
      myEntries: Array.isArray(parsed.myEntries) ? parsed.myEntries : [],
      followedPeople: Array.isArray(parsed.followedPeople) ? parsed.followedPeople : [],
      sharedLists: Array.isArray(parsed.sharedLists) ? parsed.sharedLists : [],
    };
  } catch {
    return null;
  }
}

function writeOfflineSnapshot(uid: string, snap: OfflineSnapshot): void {
  try {
    window.localStorage.setItem(`${OFFLINE_CACHE_PREFIX}${uid}`, JSON.stringify(snap));
  } catch {
    // ignore storage quota or privacy-mode errors
  }
}

function clearOfflineSnapshot(uid: string): void {
  try {
    window.localStorage.removeItem(`${OFFLINE_CACHE_PREFIX}${uid}`);
  } catch {
    // ignore storage errors
  }
}

const AppContext = createContext<AppContextValue | null>(null);

function friendlyAuthError(err: unknown): string {
  const code =
    typeof err === "object" && err !== null && "code" in err
      ? String((err as { code?: string }).code)
      : "";
  switch (code) {
    case "auth/account-exists-with-different-credential":
    case "auth/credential-already-in-use":
    case "auth/email-already-in-use":
      return "This email is already associated with another sign-in method. Sign in with your original method first, then link additional methods in Settings.";
    case "auth/provider-already-linked":
      return "That sign-in method is already linked to your account.";
    case "auth/invalid-action-code":
    case "auth/expired-action-code":
      return "This magic sign-in link has expired or was already used. Request a fresh link.";
    case "auth/invalid-email":
      return "Please enter a valid email address.";
    case "auth/popup-blocked":
    case "auth/popup-closed-by-user":
    case "auth/cancelled-popup-request":
      return "The sign-in popup was blocked or closed. Try again or open the app in a standalone browser tab.";
    case "auth/unauthorized-domain":
      return "Sign-in domain is still propagating or needs to be opened in a standalone browser tab.";
    default:
      return err instanceof Error ? err.message : "Could not complete authentication.";
  }
}

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [needsInvite, setNeedsInvite] = useState(false);
  const [circles, setCircles] = useState<Circle[]>([]);
  const [activeCircleId, setActiveCircleIdState] = useState<string | null>(null);
  const [myEntries, setMyEntries] = useState<MediaEntry[]>([]);
  const [followedPeople, setFollowedPeople] = useState<FollowedPerson[]>([]);
  const [sharedLists, setSharedLists] = useState<SharedList[]>([]);
  const [recentActivity, setRecentActivity] = useState<ActivityEvent[]>([]);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [pushSubscriptions, setPushSubscriptions] = useState<PushSubscriptionDoc[]>([]);
  const [theme, setTheme] = useState<"dark" | "light">("dark");
  const [locale, setLocaleState] = useState<AppLocale>(DEFAULT_LOCALE);
  const [isOnline, setIsOnline] = useState<boolean>(true);
  const [signInError, setSignInError] = useState<string | null>(null);
  const [isEmbeddedPreview, setIsEmbeddedPreview] = useState(false);
  const [standaloneUrl, setStandaloneUrl] = useState("");
  const [signInModalOpen, setSignInModalOpen] = useState(false);
  const [pendingEmailLinkConfirmation, setPendingEmailLinkConfirmation] = useState(false);
  const [emailLinkMode, setEmailLinkMode] = useState<"signin" | "link">("signin");
  const [onboardingOpen, setOnboardingOpen] = useState(false);
  const [providerVersion, setProviderVersion] = useState(0);

  useEffect(() => {
    const saved = window.localStorage.getItem("mt-theme");
    if (saved === "light" || saved === "dark") {
      setTheme(saved);
      document.documentElement.setAttribute("data-theme", saved);
    } else {
      document.documentElement.setAttribute("data-theme", "dark");
    }

    const savedLocale = window.localStorage.getItem(LOCALE_STORAGE_KEY);
    const initialLocale = normalizeLocale(
      savedLocale || (typeof navigator !== "undefined" ? navigator.language : DEFAULT_LOCALE)
    );
    setLocaleState(initialLocale);
    document.documentElement.lang = initialLocale;

    const savedCircleId = window.localStorage.getItem(ACTIVE_CIRCLE_STORAGE_KEY);
    if (savedCircleId) {
      setActiveCircleIdState(savedCircleId);
    }

    setIsOnline(typeof navigator !== "undefined" ? navigator.onLine : true);
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {
        // ignore SW registration failure in unsupported environments
      });
    }

    try {
      const current = new URL(window.location.href);
      if (current.hostname === "127.0.0.1") {
        current.hostname = "localhost";
      }
      setStandaloneUrl(current.toString());
      setIsEmbeddedPreview(window.self !== window.top);
    } catch {
      setIsEmbeddedPreview(true);
    }

    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);

  useEffect(() => {
    if (profile?.language) {
      const next = normalizeLocale(profile.language);
      setLocaleState(next);
      document.documentElement.lang = next;
      try {
        window.localStorage.setItem(LOCALE_STORAGE_KEY, next);
      } catch {
        // ignore storage errors
      }
    }
  }, [profile?.language]);

  const setLocale = useCallback(
    (next: AppLocale) => {
      const clean = normalizeLocale(next);
      setLocaleState(clean);
      document.documentElement.lang = clean;
      try {
        window.localStorage.setItem(LOCALE_STORAGE_KEY, clean);
      } catch {
        // ignore storage errors
      }
      if (firebaseUser && profile) {
        void updateUserPreferences(profile.uid, { language: clean }).catch(() => {
          // keep local selection even if offline
        });
      }
    },
    [firebaseUser, profile]
  );

  const t = useCallback(
    (key: I18nKey, params?: Record<string, string | number>) =>
      translate(locale, key, params),
    [locale]
  );

  const setActiveCircleId = useCallback((circleId: string) => {
    setActiveCircleIdState(circleId);
    try {
      window.localStorage.setItem(ACTIVE_CIRCLE_STORAGE_KEY, circleId);
    } catch {
      // ignore storage errors
    }
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next = prev === "dark" ? "light" : "dark";
      document.documentElement.setAttribute("data-theme", next);
      window.localStorage.setItem("mt-theme", next);
      return next;
    });
  }, []);

  const checkMembership = useCallback(async (user: User) => {
    try {
      const token = await user.getIdToken();
      const res = await fetch("/api/circle/me", {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        setProfile(null);
        setNeedsInvite(false);
        return;
      }
      const data = (await res.json()) as {
        member: boolean;
        profile: UserProfile | null;
        bootstrapped?: boolean;
      };
      if (data.member && data.profile) {
        setProfile(data.profile);
        setNeedsInvite(false);
        if (data.bootstrapped && !data.profile.onboardingCompleted) {
          setOnboardingOpen(true);
        }
      } else {
        setProfile(null);
        setNeedsInvite(true);
      }
    } catch (err) {
      console.error("Membership verification error:", err);
      const cached = readOfflineSnapshot(user.uid);
      if (cached?.profile) {
        setProfile(cached.profile);
        setNeedsInvite(false);
      } else {
        setProfile(null);
      }
    }
  }, []);

  const stripEmailLinkQueryParams = useCallback(() => {
    try {
      const cleanUrl = new URL(window.location.href);
      for (const k of ["apiKey", "oobCode", "mode", "lang", "continueUrl", "linkEmail"]) {
        cleanUrl.searchParams.delete(k);
      }
      window.history.replaceState({}, document.title, cleanUrl.pathname + cleanUrl.search + cleanUrl.hash);
    } catch {
      // ignore history errors
    }
  }, []);

  const completeEmailSignInLink = useCallback(
    async (emailOverride?: string): Promise<{ ok: boolean; error?: string }> => {
      if (typeof window === "undefined") return { ok: false, error: "Unavailable" };
      const href = window.location.href;
      if (!isSignInWithEmailLink(auth, href)) {
        return { ok: false, error: "Invalid sign-in link." };
      }

      const email = (
        emailOverride ||
        window.localStorage.getItem(EMAIL_LINK_STORAGE_KEY) ||
        ""
      ).trim();

      if (!email) {
        setPendingEmailLinkConfirmation(true);
        setSignInModalOpen(true);
        return { ok: false, error: "Please confirm your email address to complete sign-in." };
      }

      try {
        const urlObj = new URL(href);
        const isLinkFlow = urlObj.searchParams.get("linkEmail") === "1";

        if (isLinkFlow && auth.currentUser) {
          const cred = EmailAuthProvider.credentialWithLink(email, href);
          await linkWithCredential(auth.currentUser, cred);
          setProviderVersion((v) => v + 1);
        } else {
          const result = await signInWithEmailLink(auth, email, href);
          await checkMembership(result.user);
        }

        window.localStorage.removeItem(EMAIL_LINK_STORAGE_KEY);
        setPendingEmailLinkConfirmation(false);
        setSignInModalOpen(false);
        setSignInError(null);
        stripEmailLinkQueryParams();
        return { ok: true };
      } catch (err) {
        const message = friendlyAuthError(err);
        setSignInError(message);
        return { ok: false, error: message };
      }
    },
    [checkMembership, stripEmailLinkQueryParams]
  );

  // Automatically complete Email Magic Link sign-in or linking when user lands from email
  useEffect(() => {
    if (typeof window === "undefined") return;
    const href = window.location.href;
    if (!isSignInWithEmailLink(auth, href)) return;

    const urlObj = new URL(href);
    const isLinkFlow = urlObj.searchParams.get("linkEmail") === "1";
    setEmailLinkMode(isLinkFlow ? "link" : "signin");

    const savedEmail = window.localStorage.getItem(EMAIL_LINK_STORAGE_KEY);
    if (!savedEmail) {
      setPendingEmailLinkConfirmation(true);
      setSignInModalOpen(true);
      return;
    }

    // If linking to an existing signed-in user, wait until authLoading resolves
    if (isLinkFlow && authLoading) return;

    void completeEmailSignInLink(savedEmail);
  }, [authLoading, completeEmailSignInLink]);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      setSignInError(null);
      if (!user) {
        setProfile(null);
        setNeedsInvite(false);
        setCircles([]);
        setMyEntries([]);
        setFollowedPeople([]);
        setSharedLists([]);
        setRecentActivity([]);
        setNotifications([]);
        setPushSubscriptions([]);
        setOnboardingOpen(false);
        setAuthLoading(false);
        return;
      }
      const cached = readOfflineSnapshot(user.uid);
      if (cached) {
        if (cached.profile) setProfile(cached.profile);
        if (cached.circles.length > 0) setCircles(cached.circles);
        if (cached.myEntries.length > 0) setMyEntries(cached.myEntries);
        if (cached.followedPeople.length > 0) setFollowedPeople(cached.followedPeople);
        if (cached.sharedLists.length > 0) setSharedLists(cached.sharedLists);
      }
      await checkMembership(user);
      setAuthLoading(false);
    });
    return () => unsubscribe();
  }, [checkMembership]);

  // Persist user's library snapshot locally for instant offline browsing
  useEffect(() => {
    if (!firebaseUser || !profile) return;
    writeOfflineSnapshot(firebaseUser.uid, {
      savedAt: new Date().toISOString(),
      profile,
      circles,
      myEntries,
      followedPeople,
      sharedLists,
    });
  }, [firebaseUser, profile, circles, myEntries, followedPeople, sharedLists]);

  // Scoped Firestore realtime listeners: ONLY attach after Firebase Auth AND profile resolve
  useEffect(() => {
    if (!firebaseUser || !profile) {
      return;
    }

    const unsubs: Unsubscribe[] = [];

    unsubs.push(
      onSnapshot(
        doc(db, "users", firebaseUser.uid),
        (snap) => {
          if (snap.exists()) {
            setProfile(snap.data() as UserProfile);
          }
        },
        (err) => handleFirestoreError(err, OperationType.GET, `users/${firebaseUser.uid}`)
      )
    );

    unsubs.push(
      onSnapshot(
        query(
          collection(db, "circles"),
          where("memberIds", "array-contains", firebaseUser.uid)
        ),
        (snap) => {
          const list = snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<Circle, "id">) }))
            .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
          setCircles(list);
        },
        (err) => handleFirestoreError(err, OperationType.LIST, "circles")
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, "entries"), where("ownerId", "==", firebaseUser.uid)),
        (snap) => {
          const list = snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<MediaEntry, "id">) }))
            .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
          setMyEntries(list);
        },
        (err) => handleFirestoreError(err, OperationType.LIST, "entries")
      )
    );

    unsubs.push(
      onSnapshot(
        query(
          collection(db, "sharedLists"),
          where("memberIds", "array-contains", firebaseUser.uid)
        ),
        (snap) => {
          const lists = snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<SharedList, "id">) }))
            .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
          setSharedLists(lists);
        },
        (err) => handleFirestoreError(err, OperationType.LIST, "sharedLists")
      )
    );

    unsubs.push(
      onSnapshot(
        query(
          collection(db, "notifications"),
          where("recipientId", "==", firebaseUser.uid)
        ),
        (snap) => {
          const items = snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<AppNotification, "id">) }))
            .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
            .slice(0, 100);
          setNotifications(items);
        },
        (err) => handleFirestoreError(err, OperationType.LIST, "notifications")
      )
    );

    unsubs.push(
      onSnapshot(
        query(
          collection(db, "pushSubscriptions"),
          where("ownerId", "==", firebaseUser.uid)
        ),
        (snap) => {
          const subs = snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<PushSubscriptionDoc, "id">) }))
            .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
          setPushSubscriptions(subs);
        },
        (err) => handleFirestoreError(err, OperationType.LIST, "pushSubscriptions")
      )
    );

    unsubs.push(
      onSnapshot(
        query(
          collection(db, "followedPeople"),
          where("ownerId", "==", firebaseUser.uid)
        ),
        (snap) => {
          const people = snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<FollowedPerson, "id">) }))
            .sort((a, b) => a.name.localeCompare(b.name));
          setFollowedPeople(people);
        },
        (err) => handleFirestoreError(err, OperationType.LIST, "followedPeople")
      )
    );

    return () => {
      for (const unsub of unsubs) {
        unsub();
      }
    };
  }, [firebaseUser, profile?.uid]);

  const activeCircle = useMemo(() => {
    if (circles.length === 0) return null;
    if (activeCircleId) {
      const found = circles.find((c) => c.id === activeCircleId);
      if (found) return found;
    }
    return circles[0];
  }, [circles, activeCircleId]);

  useEffect(() => {
    if (activeCircle && activeCircle.id !== activeCircleId) {
      setActiveCircleId(activeCircle.id);
    }
  }, [activeCircle, activeCircleId, setActiveCircleId]);

  const circleMembers = useMemo<CircleMemberSummary[]>(() => {
    if (!activeCircle) return [];
    const profiles = activeCircle.memberProfiles || {};
    return activeCircle.memberIds
      .map((uid) => profiles[uid])
      .filter((m): m is CircleMemberSummary => Boolean(m))
      .sort((a, b) => {
        if (a.uid === activeCircle.ownerId) return -1;
        if (b.uid === activeCircle.ownerId) return 1;
        if (a.role !== b.role) return a.role === "admin" ? -1 : 1;
        return a.displayName.localeCompare(b.displayName);
      });
  }, [activeCircle]);

  const isActiveCircleAdmin = useMemo(() => {
    if (!activeCircle || !profile) return false;
    return (
      activeCircle.ownerId === profile.uid ||
      activeCircle.adminIds.includes(profile.uid)
    );
  }, [activeCircle, profile]);

  // Isolated activity feed strictly scoped to the active circle's subcollection
  useEffect(() => {
    if (!firebaseUser || !profile || !activeCircle) {
      setRecentActivity([]);
      return;
    }

    const unsub = onSnapshot(
      query(
        collection(db, "circles", activeCircle.id, "activity"),
        orderBy("createdAt", "desc"),
        limit(30)
      ),
      (snap) => {
        const events = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<ActivityEvent, "id">),
        }));
        setRecentActivity(events);
      },
      (err) => {
        if ((err as { code?: string })?.code === "permission-denied") {
          setRecentActivity([]);
          return;
        }
        handleFirestoreError(
          err,
          OperationType.LIST,
          `circles/${activeCircle.id}/activity`
        );
      }
    );

    return () => unsub();
  }, [firebaseUser, profile?.uid, activeCircle?.id]);

  const signInWithGoogle = useCallback(async (): Promise<User | null> => {
    setSignInError(null);
    const current = new URL(window.location.href);
    if (current.hostname === "127.0.0.1") {
      current.hostname = "localhost";
      window.location.replace(current.toString());
      return null;
    }

    try {
      const result = await signInWithPopup(auth, new GoogleAuthProvider());
      setSignInModalOpen(false);
      await checkMembership(result.user);
      return result.user;
    } catch (err: unknown) {
      setSignInError(friendlyAuthError(err));
      return null;
    }
  }, [checkMembership]);

  const sendEmailSignInLink = useCallback(
    async (
      email: string,
      redirectPath?: string
    ): Promise<{ ok: boolean; error?: string }> => {
      const trimmed = email.trim();
      if (!trimmed || !trimmed.includes("@")) {
        return { ok: false, error: "Please enter a valid email address." };
      }
      try {
        const origin = window.location.origin.replace("127.0.0.1", "localhost");
        const safePath =
          redirectPath && redirectPath.startsWith("/") ? redirectPath : "/";
        await sendSignInLinkToEmail(auth, trimmed, {
          url: `${origin}${safePath}`,
          handleCodeInApp: true,
        });
        window.localStorage.setItem(EMAIL_LINK_STORAGE_KEY, trimmed);
        return { ok: true };
      } catch (err) {
        return { ok: false, error: friendlyAuthError(err) };
      }
    },
    []
  );

  const linkGoogleAccount = useCallback(async (): Promise<{
    ok: boolean;
    error?: string;
  }> => {
    if (!auth.currentUser) {
      return { ok: false, error: "Please sign in first." };
    }
    try {
      await linkWithPopup(auth.currentUser, new GoogleAuthProvider());
      setProviderVersion((v) => v + 1);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: friendlyAuthError(err) };
    }
  }, []);

  const sendEmailLinkForAccountLinking = useCallback(
    async (email: string): Promise<{ ok: boolean; error?: string }> => {
      if (!auth.currentUser) {
        return { ok: false, error: "Please sign in first." };
      }
      const trimmed = email.trim();
      if (!trimmed || !trimmed.includes("@")) {
        return { ok: false, error: "Please enter a valid email address." };
      }
      try {
        const origin = window.location.origin.replace("127.0.0.1", "localhost");
        await sendSignInLinkToEmail(auth, trimmed, {
          url: `${origin}/preferences?tab=privacy&linkEmail=1`,
          handleCodeInApp: true,
        });
        window.localStorage.setItem(EMAIL_LINK_STORAGE_KEY, trimmed);
        return { ok: true };
      } catch (err) {
        return { ok: false, error: friendlyAuthError(err) };
      }
    },
    []
  );

  const signOut = useCallback(async () => {
    const uid = auth.currentUser?.uid;
    if (uid) clearOfflineSnapshot(uid);
    await firebaseSignOut(auth);
  }, []);

  const refreshMembership = useCallback(async () => {
    if (auth.currentUser) {
      await checkMembership(auth.currentUser);
    }
  }, [checkMembership]);

  const redeemInviteCode = useCallback(
    async (
      code: string
    ): Promise<{ ok: boolean; circleId?: string; circleName?: string; error?: string }> => {
      const user = auth.currentUser;
      if (!user) {
        return { ok: false, error: "Please sign in first." };
      }
      const hadProfileBefore = Boolean(profile);
      const token = await user.getIdToken();
      const res = await fetch("/api/circle/join", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ inviteCode: code.trim() }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        member?: boolean;
        profile?: UserProfile;
        circleId?: string;
        circleName?: string;
        error?: string;
      };
      if (!res.ok || !data.profile) {
        return { ok: false, error: data.error || "Invalid invite code." };
      }
      setProfile(data.profile);
      setNeedsInvite(false);
      if (data.circleId) {
        setActiveCircleId(data.circleId);
      }
      if (!hadProfileBefore && !data.profile.onboardingCompleted) {
        setOnboardingOpen(true);
      }
      return {
        ok: true,
        circleId: data.circleId,
        circleName: data.circleName,
      };
    },
    [profile, setActiveCircleId]
  );

  const getIdToken = useCallback(async () => {
    if (!auth.currentUser) return null;
    return auth.currentUser.getIdToken();
  }, []);

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications]
  );

  const linkedProviders = useMemo(() => {
    void providerVersion;
    if (!firebaseUser) return [];
    return Array.from(new Set(firebaseUser.providerData.map((p) => p.providerId)));
  }, [firebaseUser, providerVersion]);

  const openSignInModal = useCallback(() => {
    setSignInError(null);
    setSignInModalOpen(true);
  }, []);

  const closeSignInModal = useCallback(() => {
    setSignInModalOpen(false);
    setPendingEmailLinkConfirmation(false);
  }, []);

  const openOnboarding = useCallback(() => setOnboardingOpen(true), []);
  const closeOnboarding = useCallback(() => setOnboardingOpen(false), []);

  const value = useMemo<AppContextValue>(
    () => ({
      firebaseUser,
      authLoading,
      profile,
      needsInvite,
      circles,
      activeCircleId: activeCircle?.id || null,
      activeCircle,
      isActiveCircleAdmin,
      setActiveCircleId,
      circleMembers,
      myEntries,
      followedPeople,
      sharedLists,
      recentActivity,
      notifications,
      unreadCount,
      pushSubscriptions,
      theme,
      toggleTheme,
      locale,
      setLocale,
      t,
      isOnline,
      signInError,
      isEmbeddedPreview,
      standaloneUrl,
      signInModalOpen,
      openSignInModal,
      closeSignInModal,
      pendingEmailLinkConfirmation,
      emailLinkMode,
      linkedProviders,
      onboardingOpen,
      openOnboarding,
      closeOnboarding,
      signInWithGoogle,
      sendEmailSignInLink,
      completeEmailSignInLink,
      linkGoogleAccount,
      sendEmailLinkForAccountLinking,
      signOut,
      refreshMembership,
      redeemInviteCode,
      getIdToken,
    }),
    [
      firebaseUser,
      authLoading,
      profile,
      needsInvite,
      circles,
      activeCircle,
      isActiveCircleAdmin,
      setActiveCircleId,
      circleMembers,
      myEntries,
      followedPeople,
      sharedLists,
      recentActivity,
      notifications,
      unreadCount,
      pushSubscriptions,
      theme,
      toggleTheme,
      locale,
      setLocale,
      t,
      isOnline,
      signInError,
      isEmbeddedPreview,
      standaloneUrl,
      signInModalOpen,
      openSignInModal,
      closeSignInModal,
      pendingEmailLinkConfirmation,
      emailLinkMode,
      linkedProviders,
      onboardingOpen,
      openOnboarding,
      closeOnboarding,
      signInWithGoogle,
      sendEmailSignInLink,
      completeEmailSignInLink,
      linkGoogleAccount,
      sendEmailLinkForAccountLinking,
      signOut,
      refreshMembership,
      redeemInviteCode,
      getIdToken,
    ]
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useApp must be used inside AppProvider");
  return ctx;
}

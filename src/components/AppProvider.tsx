"use client";

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import {
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut as firebaseSignOut,
  type User,
} from "firebase/auth";
import {
  collection,
  limit,
  onSnapshot,
  orderBy,
  query,
  where,
  type Unsubscribe,
} from "firebase/firestore";
import { auth, db, handleFirestoreError, OperationType } from "@/lib/firebase-client";
import type {
  ActivityEvent,
  AppNotification,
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
  circleMembers: UserProfile[];
  myEntries: MediaEntry[];
  followedPeople: FollowedPerson[];
  sharedLists: SharedList[];
  recentActivity: ActivityEvent[];
  notifications: AppNotification[];
  unreadCount: number;
  pushSubscriptions: PushSubscriptionDoc[];
  theme: "dark" | "light";
  toggleTheme: () => void;
  signInError: string | null;
  isEmbeddedPreview: boolean;
  standaloneUrl: string;
  signInWithGoogle: () => Promise<User | null>;
  signOut: () => Promise<void>;
  refreshMembership: () => Promise<void>;
  redeemInviteCode: (code: string) => Promise<{ ok: boolean; error?: string }>;
  getIdToken: () => Promise<string | null>;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [needsInvite, setNeedsInvite] = useState(false);
  const [circleMembers, setCircleMembers] = useState<UserProfile[]>([]);
  const [myEntries, setMyEntries] = useState<MediaEntry[]>([]);
  const [followedPeople, setFollowedPeople] = useState<FollowedPerson[]>([]);
  const [sharedLists, setSharedLists] = useState<SharedList[]>([]);
  const [recentActivity, setRecentActivity] = useState<ActivityEvent[]>([]);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [pushSubscriptions, setPushSubscriptions] = useState<PushSubscriptionDoc[]>([]);
  const [theme, setTheme] = useState<"dark" | "light">("dark");
  const [signInError, setSignInError] = useState<string | null>(null);
  const [isEmbeddedPreview, setIsEmbeddedPreview] = useState(false);
  const [standaloneUrl, setStandaloneUrl] = useState("");

  useEffect(() => {
    const saved = window.localStorage.getItem("mt-theme");
    if (saved === "light" || saved === "dark") {
      setTheme(saved);
      document.documentElement.setAttribute("data-theme", saved);
    } else {
      document.documentElement.setAttribute("data-theme", "dark");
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
      };
      if (data.member && data.profile) {
        setProfile(data.profile);
        setNeedsInvite(false);
      } else {
        setProfile(null);
        setNeedsInvite(true);
      }
    } catch (err) {
      console.error("Membership verification error:", err);
      setProfile(null);
    }
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      setSignInError(null);
      if (!user) {
        setProfile(null);
        setNeedsInvite(false);
        setCircleMembers([]);
        setMyEntries([]);
        setFollowedPeople([]);
        setSharedLists([]);
        setRecentActivity([]);
        setNotifications([]);
        setPushSubscriptions([]);
        setAuthLoading(false);
        return;
      }
      await checkMembership(user);
      setAuthLoading(false);
    });
    return () => unsubscribe();
  }, [checkMembership]);

  // Scoped Firestore realtime listeners: ONLY attach after Firebase Auth AND circle membership resolve
  useEffect(() => {
    if (!firebaseUser || !profile) {
      return;
    }

    const unsubs: Unsubscribe[] = [];

    unsubs.push(
      onSnapshot(
        collection(db, "users"),
        (snap) => {
          const members = snap.docs
            .map((d) => d.data() as UserProfile)
            .sort((a, b) => a.displayName.localeCompare(b.displayName));
          setCircleMembers(members);
          const self = members.find((m) => m.uid === firebaseUser.uid);
          if (self) setProfile(self);
        },
        (err) => handleFirestoreError(err, OperationType.LIST, "users")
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
        query(collection(db, "activity"), orderBy("createdAt", "desc"), limit(30)),
        (snap) => {
          const events = snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<ActivityEvent, "id">),
          }));
          setRecentActivity(events);
        },
        (err) => handleFirestoreError(err, OperationType.LIST, "activity")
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
      await checkMembership(result.user);
      return result.user;
    } catch (err: unknown) {
      const code =
        typeof err === "object" && err !== null && "code" in err
          ? String((err as { code?: string }).code)
          : "";
      if (
        code === "auth/popup-blocked" ||
        code === "auth/popup-closed-by-user" ||
        code === "auth/cancelled-popup-request" ||
        code === "auth/unauthorized-domain"
      ) {
        setSignInError(
          code === "auth/unauthorized-domain"
            ? "Sign-in domain is still propagating or needs to be opened in a standalone browser tab."
            : "The sign-in popup was blocked or closed. Try again or open the app in a standalone browser tab."
        );
      } else {
        setSignInError(
          err instanceof Error ? err.message : "Could not complete Google Sign-In."
        );
      }
      return null;
    }
  }, [checkMembership]);

  const signOut = useCallback(async () => {
    await firebaseSignOut(auth);
  }, []);

  const refreshMembership = useCallback(async () => {
    if (auth.currentUser) {
      await checkMembership(auth.currentUser);
    }
  }, [checkMembership]);

  const redeemInviteCode = useCallback(
    async (code: string): Promise<{ ok: boolean; error?: string }> => {
      const user = auth.currentUser;
      if (!user) {
        return { ok: false, error: "Please sign in with Google first." };
      }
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
        error?: string;
      };
      if (!res.ok || !data.profile) {
        return { ok: false, error: data.error || "Invalid invite code." };
      }
      setProfile(data.profile);
      setNeedsInvite(false);
      return { ok: true };
    },
    []
  );

  const getIdToken = useCallback(async () => {
    if (!auth.currentUser) return null;
    return auth.currentUser.getIdToken();
  }, []);

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications]
  );

  const value = useMemo<AppContextValue>(
    () => ({
      firebaseUser,
      authLoading,
      profile,
      needsInvite,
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
      signInError,
      isEmbeddedPreview,
      standaloneUrl,
      signInWithGoogle,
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
      signInError,
      isEmbeddedPreview,
      standaloneUrl,
      signInWithGoogle,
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

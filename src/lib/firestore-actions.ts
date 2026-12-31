"use client";

import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  setDoc,
  updateDoc,
  writeBatch,
} from "firebase/firestore";
import { trackFeature } from "./analytics-client";
import { auth, db, handleFirestoreError, OperationType } from "./firebase-client";
import { followPersonDocId } from "./person-tracking";
import { entryDocId, getEffectiveNickname, todayIsoDate } from "./tracking";
import type {
  ActivityAction,
  Circle,
  FollowedPerson,
  MediaEntry,
  MediaType,
  NextEpisodeInfo,
  NotificationPrefs,
  PersonRoleFilter,
  PrivateNote,
  SharedListItem,
  UserProfile,
  WatchStatus,
} from "./types";

export async function emitCircleNotification(
  payload:
    | {
        type: "friend_review";
        tmdbId: number;
        mediaType: MediaType;
        title: string;
        posterPath?: string;
        rating?: number | null;
        hasNote?: boolean;
      }
    | {
        type: "shared_list_added_item";
        listId: string;
        tmdbId: number;
        mediaType: MediaType;
        title: string;
        posterPath?: string;
      }
    | {
        type: "shared_list_created";
        listId: string;
      }
) {
  try {
    const token = await auth.currentUser?.getIdToken();
    if (!token) return;
    await fetch("/api/notifications/emit", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(payload),
    });
  } catch (err) {
    console.warn("Notification emit skipped:", err);
  }
}

export async function logActivity(params: {
  profile: UserProfile;
  action: ActivityAction;
  tmdbId: number;
  mediaType: MediaType;
  title: string;
  posterPath?: string | null;
  rating?: number | null;
  episodeLabel?: string;
  listName?: string;
  circleId?: string;
}) {
  try {
    const token = await auth.currentUser?.getIdToken();
    if (!token) return;
    await fetch("/api/circle/activity", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        action: params.action,
        tmdbId: params.tmdbId,
        mediaType: params.mediaType,
        title: params.title.slice(0, 200),
        posterPath: params.posterPath || "",
        ...(typeof params.rating === "number" ? { rating: params.rating } : {}),
        ...(params.episodeLabel ? { episodeLabel: params.episodeLabel.slice(0, 40) } : {}),
        ...(params.listName ? { listName: params.listName.slice(0, 100) } : {}),
        ...(params.circleId ? { circleId: params.circleId } : {}),
      }),
    });
  } catch (err) {
    console.warn("Activity log skipped:", err);
  }
}

export async function postCircleMessage(params: {
  circleId: string;
  message: string;
  isSpoiler?: boolean;
  taggedTitle?: {
    tmdbId: number;
    mediaType: MediaType;
    title: string;
    posterPath?: string | null;
  } | null;
}): Promise<{ ok: boolean; error?: string }> {
  const token = await auth.currentUser?.getIdToken();
  if (!token) {
    return { ok: false, error: "Please sign in first." };
  }
  const hasTag = Boolean(params.taggedTitle && params.taggedTitle.tmdbId > 0);
  const res = await fetch("/api/circle/activity", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      action: hasTag ? "recommend" : "post",
      circleId: params.circleId,
      message: params.message.trim().slice(0, 400),
      isSpoiler: Boolean(params.isSpoiler),
      ...(hasTag && params.taggedTitle
        ? {
            tmdbId: params.taggedTitle.tmdbId,
            mediaType: params.taggedTitle.mediaType,
            title: params.taggedTitle.title.slice(0, 200),
            posterPath: params.taggedTitle.posterPath || "",
          }
        : {}),
    }),
  });
  const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
  if (!res.ok) {
    return { ok: false, error: data.error || "Could not publish post." };
  }
  trackFeature(hasTag ? "circle_recommend" : "circle_post");
  if (params.isSpoiler) trackFeature("spoiler_post");
  return { ok: true };
}

export async function saveMediaEntry(params: {
  profile: UserProfile;
  existing?: MediaEntry | null;
  tmdbId: number;
  mediaType: MediaType;
  title: string;
  posterPath?: string | null;
  backdropPath?: string | null;
  releaseYear?: string;
  genres?: string[];
  runtimeMinutes?: number | null;
  tmdbRating?: number;
  seriesStatus?: string;
  status: WatchStatus;
  rating?: number | null;
  publicNote?: string;
  isSpoiler?: boolean;
  hasPrivateNote?: boolean;
  watchedAt?: string;
  watchedEpisodes?: string[];
  airedEpisodesCount?: number;
  totalSeasons?: number;
  nextEpisode?: NextEpisodeInfo | null;
  muted?: boolean;
  activityAction?: ActivityAction | null;
  episodeLabel?: string;
}) {
  const docId = entryDocId(params.profile.uid, params.mediaType, params.tmdbId);
  const path = `entries/${docId}`;
  const now = new Date().toISOString();

  const watchedAtValue =
    params.watchedAt !== undefined
      ? params.watchedAt
      : params.existing?.watchedAt ||
        (params.status === "watched" || params.status === "caught_up"
          ? todayIsoDate()
          : "");

  const entryRef = doc(db, "entries", docId);
  let preservedCreatedAt = params.existing?.createdAt;
  if (!preservedCreatedAt) {
    try {
      const existingSnap = await getDoc(entryRef);
      if (existingSnap.exists()) {
        const existingCreated = existingSnap.data()?.createdAt;
        if (typeof existingCreated === "string" && existingCreated.length > 0) {
          preservedCreatedAt = existingCreated;
        }
      }
    } catch {
      // Ignore pre-read error; write path handles authorization
    }
  }

  const payload: Record<string, unknown> = {
    ownerId: params.profile.uid,
    ownerName: getEffectiveNickname(params.profile),
    ownerPhotoURL: params.profile.photoURL || "",
    tmdbId: params.tmdbId,
    mediaType: params.mediaType,
    title: params.title.slice(0, 200),
    posterPath: params.posterPath || "",
    backdropPath: params.backdropPath || "",
    releaseYear: params.releaseYear || "",
    genres: (params.genres || []).slice(0, 8),
    runtimeMinutes:
      typeof params.runtimeMinutes === "number" ? Math.round(params.runtimeMinutes) : 0,
    tmdbRating: typeof params.tmdbRating === "number" ? params.tmdbRating : 0,
    seriesStatus: params.seriesStatus || "",
    status: params.status,
    rating: params.rating !== undefined ? params.rating : params.existing?.rating ?? null,
    publicNote:
      params.publicNote !== undefined
        ? params.publicNote.slice(0, 2000)
        : params.existing?.publicNote || "",
    isSpoiler:
      params.isSpoiler !== undefined
        ? params.isSpoiler
        : Boolean(params.existing?.isSpoiler),
    hasPrivateNote:
      params.hasPrivateNote !== undefined
        ? params.hasPrivateNote
        : Boolean(params.existing?.hasPrivateNote),
    watchedAt: watchedAtValue,
    watchedEpisodes:
      params.watchedEpisodes !== undefined
        ? params.watchedEpisodes
        : params.existing?.watchedEpisodes || [],
    airedEpisodesCount:
      params.airedEpisodesCount !== undefined
        ? params.airedEpisodesCount
        : params.existing?.airedEpisodesCount || 0,
    totalSeasons:
      params.totalSeasons !== undefined
        ? params.totalSeasons
        : params.existing?.totalSeasons || 0,
    nextEpisode:
      params.nextEpisode !== undefined
        ? params.nextEpisode
        : params.existing?.nextEpisode ?? null,
    muted: params.muted !== undefined ? params.muted : Boolean(params.existing?.muted),
    createdAt: preservedCreatedAt || now,
    updatedAt: now,
  };

  try {
    await setDoc(entryRef, payload, { merge: true });
    trackFeature("entry_save");
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }

  if (params.activityAction) {
    await logActivity({
      profile: params.profile,
      action: params.activityAction,
      tmdbId: params.tmdbId,
      mediaType: params.mediaType,
      title: params.title,
      posterPath: params.posterPath,
      rating: typeof payload.rating === "number" ? (payload.rating as number) : undefined,
      episodeLabel: params.episodeLabel,
    });
  }
}

export async function toggleEntryMuted(
  uid: string,
  mediaType: MediaType,
  tmdbId: number,
  muted: boolean
) {
  const docId = entryDocId(uid, mediaType, tmdbId);
  const path = `entries/${docId}`;
  try {
    await updateDoc(doc(db, "entries", docId), {
      muted,
      updatedAt: new Date().toISOString(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function removeMediaEntry(uid: string, mediaType: MediaType, tmdbId: number) {
  const docId = entryDocId(uid, mediaType, tmdbId);
  try {
    await deleteDoc(doc(db, "entries", docId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `entries/${docId}`);
  }
}

export async function loadPrivateNote(
  uid: string,
  mediaType: MediaType,
  tmdbId: number
): Promise<PrivateNote | null> {
  const docId = entryDocId(uid, mediaType, tmdbId);
  const path = `privateNotes/${docId}`;
  try {
    const snap = await getDoc(doc(db, "privateNotes", docId));
    if (!snap.exists()) return null;
    return snap.data() as PrivateNote;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function savePrivateNote(params: {
  uid: string;
  mediaType: MediaType;
  tmdbId: number;
  text: string;
}) {
  const docId = entryDocId(params.uid, params.mediaType, params.tmdbId);
  const path = `privateNotes/${docId}`;
  const trimmed = params.text.trim().slice(0, 5000);
  try {
    if (!trimmed) {
      await deleteDoc(doc(db, "privateNotes", docId));
    } else {
      await setDoc(doc(db, "privateNotes", docId), {
        ownerId: params.uid,
        tmdbId: params.tmdbId,
        mediaType: params.mediaType,
        text: trimmed,
        updatedAt: new Date().toISOString(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function updateUserPreferences(
  _uid: string,
  updates: {
    nickname?: string;
    displayName?: string;
    region?: string;
    language?: import("./types").AppLocale;
    streamingServiceIds?: number[];
    notificationPrefs?: NotificationPrefs;
    mediaPrefs?: import("./types").MediaPreferences;
    activityPrivacy?: import("./types").ActivityPrivacyPrefs;
    onboardingCompleted?: boolean;
    onboardingDismissed?: boolean;
  }
) {
  const token = await auth.currentUser?.getIdToken();
  if (!token) {
    throw new Error("Please sign in first.");
  }
  const res = await fetch("/api/circle/profile", {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(updates),
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error || "Failed to save profile preferences.");
  }
}

export async function createSharedList(params: {
  profile: UserProfile;
  circleId: string;
  name: string;
  description?: string;
  memberIds: string[];
}): Promise<string> {
  const path = "sharedLists";
  const now = new Date().toISOString();
  const uniqueMembers = Array.from(new Set([params.profile.uid, ...params.memberIds]));
  try {
    const ref = await addDoc(collection(db, path), {
      circleId: params.circleId,
      name: params.name.trim().slice(0, 100),
      description: (params.description || "").trim().slice(0, 500),
      ownerId: params.profile.uid,
      memberIds: uniqueMembers,
      createdAt: now,
      updatedAt: now,
    });
    if (uniqueMembers.length > 1) {
      void emitCircleNotification({ type: "shared_list_created", listId: ref.id });
    }
    return ref.id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateSharedListMembers(listId: string, memberIds: string[]) {
  const path = `sharedLists/${listId}`;
  try {
    await updateDoc(doc(db, "sharedLists", listId), {
      memberIds: Array.from(new Set(memberIds)),
      updatedAt: new Date().toISOString(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteSharedList(listId: string) {
  const path = `sharedLists/${listId}`;
  try {
    await deleteDoc(doc(db, "sharedLists", listId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function addItemToSharedList(params: {
  listId: string;
  listName: string;
  circleId: string;
  profile: UserProfile;
  tmdbId: number;
  mediaType: MediaType;
  title: string;
  posterPath?: string | null;
  releaseYear?: string;
  tmdbRating?: number;
}) {
  const itemId = `${params.mediaType}_${params.tmdbId}`;
  const path = `sharedLists/${params.listId}/items/${itemId}`;
  const itemRef = doc(db, "sharedLists", params.listId, "items", itemId);
  const now = new Date().toISOString();
  let isNew = true;
  try {
    const existing = await getDoc(itemRef);
    if (existing.exists()) {
      isNew = false;
      await updateDoc(itemRef, {
        title: params.title.slice(0, 200),
        posterPath: params.posterPath || "",
        releaseYear: params.releaseYear || "",
        tmdbRating: typeof params.tmdbRating === "number" ? params.tmdbRating : 0,
      });
    } else {
      await setDoc(itemRef, {
        listId: params.listId,
        tmdbId: params.tmdbId,
        mediaType: params.mediaType,
        title: params.title.slice(0, 200),
        posterPath: params.posterPath || "",
        releaseYear: params.releaseYear || "",
        tmdbRating: typeof params.tmdbRating === "number" ? params.tmdbRating : 0,
        addedBy: params.profile.uid,
        addedByName: getEffectiveNickname(params.profile),
        addedAt: now,
      } satisfies Omit<SharedListItem, "id">);
    }

    await updateDoc(doc(db, "sharedLists", params.listId), {
      updatedAt: now,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }

  if (isNew) {
    await logActivity({
      profile: params.profile,
      action: "added_to_shared_list",
      tmdbId: params.tmdbId,
      mediaType: params.mediaType,
      title: params.title,
      posterPath: params.posterPath,
      listName: params.listName,
      circleId: params.circleId,
    });
    void emitCircleNotification({
      type: "shared_list_added_item",
      listId: params.listId,
      tmdbId: params.tmdbId,
      mediaType: params.mediaType,
      title: params.title,
      posterPath: params.posterPath || "",
    });
  }
}

export async function removeItemFromSharedList(listId: string, itemId: string) {
  const path = `sharedLists/${listId}/items/${itemId}`;
  try {
    await deleteDoc(doc(db, "sharedLists", listId, "items", itemId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function markNotificationRead(notificationId: string) {
  const path = `notifications/${notificationId}`;
  try {
    await updateDoc(doc(db, "notifications", notificationId), { read: true });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function markAllNotificationsRead(notificationIds: string[]) {
  if (notificationIds.length === 0) return;
  try {
    const batch = writeBatch(db);
    for (const id of notificationIds.slice(0, 400)) {
      batch.update(doc(db, "notifications", id), { read: true });
    }
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, "notifications");
  }
}

export async function deleteNotification(notificationId: string) {
  const path = `notifications/${notificationId}`;
  try {
    await deleteDoc(doc(db, "notifications", notificationId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function clearReadNotifications(notificationIds: string[]) {
  if (notificationIds.length === 0) return;
  try {
    const batch = writeBatch(db);
    for (const id of notificationIds.slice(0, 400)) {
      batch.delete(doc(db, "notifications", id));
    }
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, "notifications");
  }
}

export async function followOrUpdatePerson(
  personId: number,
  roleFilter?: PersonRoleFilter
): Promise<{ ok: boolean; follow?: FollowedPerson; error?: string }> {
  const token = await auth.currentUser?.getIdToken();
  if (!token) {
    return { ok: false, error: "Please sign in first." };
  }
  const res = await fetch("/api/people/follow", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ personId, ...(roleFilter ? { roleFilter } : {}) }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    follow?: FollowedPerson;
    error?: string;
  };
  if (!res.ok || !data.follow) {
    return { ok: false, error: data.error || "Failed to follow person." };
  }
  return { ok: true, follow: data.follow };
}

export async function toggleFollowedPersonMuted(
  uid: string,
  personId: number,
  muted: boolean
) {
  const docId = followPersonDocId(uid, personId);
  const path = `followedPeople/${docId}`;
  try {
    await updateDoc(doc(db, "followedPeople", docId), {
      muted,
      updatedAt: new Date().toISOString(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function unfollowPerson(uid: string, personId: number) {
  const docId = followPersonDocId(uid, personId);
  const path = `followedPeople/${docId}`;
  try {
    await deleteDoc(doc(db, "followedPeople", docId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function createCircle(params: {
  name: string;
  description?: string;
  maxMembers?: number;
}): Promise<{ ok: boolean; circle?: Circle; error?: string }> {
  const token = await auth.currentUser?.getIdToken();
  if (!token) return { ok: false, error: "Please sign in first." };
  const res = await fetch("/api/circles", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(params),
  });
  const data = (await res.json().catch(() => ({}))) as {
    circle?: Circle;
    error?: string;
  };
  if (!res.ok || !data.circle) {
    return { ok: false, error: data.error || "Failed to create circle." };
  }
  return { ok: true, circle: data.circle };
}

export async function updateCircleSettings(
  circleId: string,
  updates: { name?: string; description?: string; maxMembers?: number }
): Promise<{ ok: boolean; circle?: Circle; error?: string }> {
  const token = await auth.currentUser?.getIdToken();
  if (!token) return { ok: false, error: "Please sign in first." };
  const res = await fetch(`/api/circles/${encodeURIComponent(circleId)}`, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(updates),
  });
  const data = (await res.json().catch(() => ({}))) as {
    circle?: Circle;
    error?: string;
  };
  if (!res.ok || !data.circle) {
    return { ok: false, error: data.error || "Failed to update circle settings." };
  }
  return { ok: true, circle: data.circle };
}

export async function deleteCircle(
  circleId: string
): Promise<{ ok: boolean; error?: string }> {
  const token = await auth.currentUser?.getIdToken();
  if (!token) return { ok: false, error: "Please sign in first." };
  const res = await fetch(`/api/circles/${encodeURIComponent(circleId)}`, {
    method: "DELETE",
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) {
    return { ok: false, error: data.error || "Failed to delete circle." };
  }
  return { ok: true };
}

export async function updateCircleMemberRole(
  circleId: string,
  targetUid: string,
  action: "promote" | "demote"
): Promise<{ ok: boolean; error?: string }> {
  const token = await auth.currentUser?.getIdToken();
  if (!token) return { ok: false, error: "Please sign in first." };
  const res = await fetch(`/api/circles/${encodeURIComponent(circleId)}/members`, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ targetUid, action }),
  });
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) {
    return { ok: false, error: data.error || "Failed to update member role." };
  }
  return { ok: true };
}

export async function removeOrLeaveCircle(
  circleId: string,
  targetUid: string
): Promise<{ ok: boolean; error?: string }> {
  const token = await auth.currentUser?.getIdToken();
  if (!token) return { ok: false, error: "Please sign in first." };
  const res = await fetch(
    `/api/circles/${encodeURIComponent(circleId)}/members?uid=${encodeURIComponent(targetUid)}`,
    {
      method: "DELETE",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ targetUid }),
    }
  );
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) {
    return { ok: false, error: data.error || "Failed to remove member from circle." };
  }
  return { ok: true };
}

export async function toggleActivityReaction(
  circleId: string,
  activityId: string,
  emoji: string
): Promise<{ ok: boolean; error?: string }> {
  const token = await auth.currentUser?.getIdToken();
  if (!token) return { ok: false, error: "Please sign in first." };
  const res = await fetch(
    `/api/circles/${encodeURIComponent(circleId)}/activity/${encodeURIComponent(activityId)}/react`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ emoji }),
    }
  );
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    return { ok: false, error: data.error || "Failed to update reaction." };
  }
  trackFeature("reaction");
  return { ok: true };
}

export async function addActivityComment(
  circleId: string,
  activityId: string,
  text: string
): Promise<{ ok: boolean; error?: string }> {
  const token = await auth.currentUser?.getIdToken();
  if (!token) return { ok: false, error: "Please sign in first." };
  const res = await fetch(
    `/api/circles/${encodeURIComponent(circleId)}/activity/${encodeURIComponent(activityId)}/comments`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ text }),
    }
  );
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    return { ok: false, error: data.error || "Failed to post reply." };
  }
  trackFeature("comment");
  return { ok: true };
}

export async function deleteActivityComment(
  circleId: string,
  activityId: string,
  commentId: string
): Promise<{ ok: boolean; error?: string }> {
  const token = await auth.currentUser?.getIdToken();
  if (!token) return { ok: false, error: "Please sign in first." };
  const res = await fetch(
    `/api/circles/${encodeURIComponent(circleId)}/activity/${encodeURIComponent(activityId)}/comments?commentId=${encodeURIComponent(commentId)}`,
    {
      method: "DELETE",
      headers: { Authorization: `Bearer ${token}` },
    }
  );
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    return { ok: false, error: data.error || "Failed to delete reply." };
  }
  return { ok: true };
}

export async function deleteActivityItem(
  circleId: string,
  activityId: string
): Promise<{ ok: boolean; error?: string }> {
  const token = await auth.currentUser?.getIdToken();
  if (!token) return { ok: false, error: "Please sign in first." };
  const res = await fetch(
    `/api/circle/activity?circleId=${encodeURIComponent(circleId)}&activityId=${encodeURIComponent(activityId)}`,
    {
      method: "DELETE",
      headers: { Authorization: `Bearer ${token}` },
    }
  );
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    return { ok: false, error: data.error || "Failed to delete activity item." };
  }
  return { ok: true };
}

export async function clearMyCircleActivity(
  circleId: string
): Promise<{ ok: boolean; deletedCount?: number; error?: string }> {
  const token = await auth.currentUser?.getIdToken();
  if (!token) return { ok: false, error: "Please sign in first." };
  const res = await fetch(
    `/api/circle/activity?circleId=${encodeURIComponent(circleId)}&clearMine=true`,
    {
      method: "DELETE",
      headers: { Authorization: `Bearer ${token}` },
    }
  );
  const data = (await res.json().catch(() => ({}))) as {
    deletedCount?: number;
    error?: string;
  };
  if (!res.ok) {
    return { ok: false, error: data.error || "Failed to clear activity." };
  }
  return { ok: true, deletedCount: data.deletedCount || 0 };
}

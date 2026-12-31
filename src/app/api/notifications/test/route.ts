import { NextResponse } from "next/server";
import { AuthError, getAdminDb, verifyRequestAuth } from "@/lib/firebase-admin";
import { dispatchNotification } from "@/lib/notifications-server";

export async function POST(request: Request) {
  try {
    const decoded = await verifyRequestAuth(request);
    const db = getAdminDb();
    const userSnap = await db.collection("users").doc(decoded.uid).get();
    if (!userSnap.exists) {
      return NextResponse.json({ error: "Not a circle member" }, { status: 403 });
    }

    const res = await dispatchNotification({
      recipientId: decoded.uid,
      category: "episode",
      title: "ReelCircle Test Notification",
      body: "Notifications are working! You'll see new episodes, streaming drops, and circle updates here.",
      titleKey: "notif.msg.test.title",
      bodyKey: "notif.msg.test.body",
      url: "/notifications",
      skipCategoryCheck: true,
    });

    return NextResponse.json(res);
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("notifications/test error:", err);
    return NextResponse.json({ error: "Failed to send test notification" }, { status: 500 });
  }
}

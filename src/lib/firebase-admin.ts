import { getApps, initializeApp, applicationDefault, App } from "firebase-admin/app";
import { getAuth, DecodedIdToken } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import firebaseConfig from "../../firebase-applet-config.json";

function getAdminApp(): App {
  const existing = getApps();
  if (existing.length > 0) {
    return existing[0];
  }
  return initializeApp({
    credential: applicationDefault(),
    projectId: firebaseConfig.projectId,
  });
}

export function getAdminDb() {
  return getFirestore(getAdminApp(), firebaseConfig.firestoreDatabaseId);
}

export function getAdminAuth() {
  return getAuth(getAdminApp());
}

export async function verifyRequestAuth(request: Request): Promise<DecodedIdToken> {
  const header = request.headers.get("authorization") || "";
  if (!header.startsWith("Bearer ")) {
    throw new AuthError("Missing Authorization Bearer token", 401);
  }
  const token = header.slice(7).trim();
  if (!token) {
    throw new AuthError("Empty Authorization token", 401);
  }
  try {
    return await getAdminAuth().verifyIdToken(token);
  } catch {
    throw new AuthError("Invalid or expired authentication token", 401);
  }
}

export class AuthError extends Error {
  status: number;
  constructor(message: string, status = 401) {
    super(message);
    this.status = status;
  }
}

"use client";

import React, { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { KeyRound } from "lucide-react";
import { useApp } from "@/components/AppProvider";

export default function JoinInvitePage() {
  const params = useParams<{ code: string }>();
  const router = useRouter();
  const code = params.code || "";

  const {
    firebaseUser,
    authLoading,
    profile,
    signInWithGoogle,
    redeemInviteCode,
  } = useApp();

  const [status, setStatus] = useState<"idle" | "redeeming" | "error">("idle");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (authLoading) return;
    if (profile) {
      router.replace("/");
      return;
    }
    if (firebaseUser && code && status === "idle") {
      setStatus("redeeming");
      redeemInviteCode(code).then((res) => {
        if (res.ok) {
          router.replace("/");
        } else {
          setStatus("error");
          setErrorMsg(res.error || "Could not redeem this invite link.");
        }
      });
    }
  }, [authLoading, firebaseUser, profile, code, status, redeemInviteCode, router]);

  return (
    <section className="invite-gate">
      <div className="invite-gate-card">
        <div className="invite-gate-icon">
          <KeyRound size={24} />
        </div>
        <h1>You&apos;ve Been Invited to ReelCircle</h1>
        <p className="muted">
          Sign in with Google to redeem invite code <code>{code}</code> and join your friends &amp;
          family movie tracker.
        </p>

        {!firebaseUser ? (
          <button
            type="button"
            id="join-signin-btn"
            className="btn btn-primary"
            onClick={() => void signInWithGoogle()}
          >
            Sign in with Google to Join
          </button>
        ) : status === "redeeming" ? (
          <p className="secondary">Activating your invite...</p>
        ) : errorMsg ? (
          <p className="form-error" role="alert">
            {errorMsg}
          </p>
        ) : null}
      </div>
    </section>
  );
}

"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { CheckCircle2, KeyRound, Mail } from "lucide-react";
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
    sendEmailSignInLink,
    redeemInviteCode,
  } = useApp();

  const [status, setStatus] = useState<"idle" | "redeeming" | "error">("idle");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [emailInput, setEmailInput] = useState("");
  const [sendingLink, setSendingLink] = useState(false);
  const [linkSentTo, setLinkSentTo] = useState<string | null>(null);
  const [emailErr, setEmailErr] = useState<string | null>(null);

  useEffect(() => {
    if (authLoading) return;
    if (firebaseUser && code && status === "idle") {
      setStatus("redeeming");
      redeemInviteCode(code).then((res) => {
        if (res.ok) {
          router.replace(profile ? "/circle" : "/");
        } else {
          setStatus("error");
          setErrorMsg(res.error || "Could not redeem this invite link.");
        }
      });
    }
  }, [authLoading, firebaseUser, profile, code, status, redeemInviteCode, router]);

  const handleSendJoinLink = async (e: React.FormEvent) => {
    e.preventDefault();
    setEmailErr(null);
    setSendingLink(true);
    try {
      const res = await sendEmailSignInLink(emailInput, `/join/${code}`);
      if (res.ok) {
        setLinkSentTo(emailInput.trim());
      } else {
        setEmailErr(res.error || "Could not send sign-in link.");
      }
    } finally {
      setSendingLink(false);
    }
  };

  return (
    <section className="invite-gate">
      <div className="invite-gate-card">
        <div className="invite-gate-icon">
          <KeyRound size={24} />
        </div>
        <h1>You&apos;ve Been Invited to a Circle</h1>
        <p className="muted">
          {firebaseUser ? (
            <>
              Redeeming invite code <code>{code}</code> to join this private circle.
            </>
          ) : (
            <>
              Sign in with Google or a passwordless email link to redeem invite code{" "}
              <code>{code}</code> and join this private circle.
            </>
          )}
        </p>

        {!firebaseUser ? (
          linkSentTo ? (
            <div className="stack-sm" style={{ paddingTop: 6 }}>
              <div style={{ color: "var(--emerald)", display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 6, fontWeight: 600 }}>
                <CheckCircle2 size={17} /> Check your inbox!
              </div>
              <p className="muted" style={{ margin: 0, fontSize: "0.86rem" }}>
                Click the magic link sent to <strong>{linkSentTo}</strong> — it will bring you
                right back here and join the circle automatically.
              </p>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setLinkSentTo(null)}
              >
                Use another email
              </button>
            </div>
          ) : (
            <div className="stack-md" style={{ width: "100%" }}>
              <button
                type="button"
                id="join-signin-btn"
                className="btn btn-primary"
                style={{ width: "100%" }}
                onClick={() => void signInWithGoogle()}
              >
                Continue with Google
              </button>

              <div className="auth-divider">
                <span>or use any email</span>
              </div>

              <form onSubmit={handleSendJoinLink} className="stack-sm">
                <input
                  id="join-email-input"
                  type="email"
                  className="input"
                  placeholder="you@example.com"
                  value={emailInput}
                  onChange={(e) => setEmailInput(e.target.value)}
                  required
                />
                <button
                  type="submit"
                  id="join-send-email-btn"
                  className="btn btn-secondary"
                  style={{ width: "100%" }}
                  disabled={sendingLink || !emailInput.trim()}
                >
                  <Mail size={15} />
                  {sendingLink ? "Sending link..." : "Send Magic Sign-In Link"}
                </button>
              </form>

              {emailErr && (
                <p className="form-error" role="alert">
                  {emailErr}
                </p>
              )}
            </div>
          )
        ) : status === "redeeming" ? (
          <p className="secondary">Joining circle...</p>
        ) : errorMsg ? (
          <div className="stack-sm">
            <p className="form-error" role="alert">
              {errorMsg}
            </p>
            {profile && (
              <Link href="/circle" className="btn btn-secondary btn-sm">
                Go to Your Circles
              </Link>
            )}
          </div>
        ) : null}
      </div>
    </section>
  );
}

"use client";

import React, { useState } from "react";
import { CheckCircle2, Mail, Sparkles, X } from "lucide-react";
import { useApp } from "./AppProvider";

export function SignInModal() {
  const {
    signInModalOpen,
    closeSignInModal,
    pendingEmailLinkConfirmation,
    emailLinkMode,
    signInWithGoogle,
    sendEmailSignInLink,
    completeEmailSignInLink,
    signInError,
  } = useApp();

  const [email, setEmail] = useState("");
  const [sending, setSending] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);

  if (!signInModalOpen && !pendingEmailLinkConfirmation) {
    return null;
  }

  const handleSendLink = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    setSending(true);
    try {
      const currentPath =
        typeof window !== "undefined" ? window.location.pathname : "/";
      const res = await sendEmailSignInLink(email, currentPath);
      if (res.ok) {
        setSentTo(email.trim());
      } else {
        setLocalError(res.error || "Could not send sign-in link.");
      }
    } finally {
      setSending(false);
    }
  };

  const handleConfirmEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    setSending(true);
    try {
      const res = await completeEmailSignInLink(email);
      if (!res.ok) {
        setLocalError(res.error || "Could not complete sign-in.");
      }
    } finally {
      setSending(false);
    }
  };

  const handleGoogle = async () => {
    setLocalError(null);
    await signInWithGoogle();
  };

  const combinedError = localError || signInError;

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Sign in to ReelCircle"
    >
      <div className="modal-card" style={{ maxWidth: 440 }}>
        <div className="row-between">
          <h2 style={{ fontSize: "1.25rem", display: "inline-flex", alignItems: "center", gap: 8 }}>
            <Sparkles size={18} style={{ color: "var(--accent)" }} />
            {pendingEmailLinkConfirmation
              ? emailLinkMode === "link"
                ? "Confirm Email to Link"
                : "Confirm Your Email"
              : "Sign in to ReelCircle"}
          </h2>
          <button
            type="button"
            className="icon-btn"
            onClick={() => {
              setSentTo(null);
              setLocalError(null);
              closeSignInModal();
            }}
            aria-label="Close sign-in modal"
          >
            <X size={16} />
          </button>
        </div>

        {pendingEmailLinkConfirmation ? (
          <form onSubmit={handleConfirmEmail} className="stack-md">
            <p className="muted" style={{ margin: 0, fontSize: "0.88rem" }}>
              You opened this magic sign-in link on a new browser or device. Enter the email
              address you requested the link for to finish signing in.
            </p>
            <input
              id="confirm-email-link-input"
              type="email"
              className="input"
              placeholder="you@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              autoFocus
            />
            {combinedError && (
              <p className="form-error" role="alert">
                {combinedError}
              </p>
            )}
            <button
              type="submit"
              className="btn btn-primary"
              disabled={sending || !email.trim()}
            >
              {sending ? "Verifying..." : "Complete Sign-In"}
            </button>
          </form>
        ) : sentTo ? (
          <div className="stack-md" style={{ textAlign: "center", padding: "8px 0" }}>
            <div
              style={{
                width: 48,
                height: 48,
                borderRadius: 14,
                margin: "0 auto",
                display: "grid",
                placeItems: "center",
                background: "var(--emerald-soft)",
                color: "var(--emerald)",
              }}
            >
              <CheckCircle2 size={24} />
            </div>
            <div className="stack-sm" style={{ gap: 6 }}>
              <h3 style={{ margin: 0 }}>Check your inbox</h3>
              <p className="muted" style={{ margin: 0, fontSize: "0.88rem" }}>
                We sent a one-click passwordless sign-in link to <strong>{sentTo}</strong>. Click
                the link in your email to sign in automatically.
              </p>
            </div>
            <div className="row-wrap" style={{ justifyContent: "center" }}>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => {
                  setSentTo(null);
                  setLocalError(null);
                }}
              >
                Use a different email
              </button>
            </div>
          </div>
        ) : (
          <div className="stack-md">
            <p className="muted" style={{ margin: 0, fontSize: "0.88rem" }}>
              Sign in with Google or use a passwordless magic link with any email address
              (iCloud, Outlook, Yahoo, Proton, or work email).
            </p>

            <button
              type="button"
              id="modal-google-signin-btn"
              className="btn btn-primary"
              style={{ width: "100%" }}
              onClick={() => void handleGoogle()}
            >
              Continue with Google
            </button>

            <div className="auth-divider">
              <span>or sign in without a password</span>
            </div>

            <form onSubmit={handleSendLink} className="stack-sm">
              <label htmlFor="magic-email-input" style={{ fontSize: "0.83rem", fontWeight: 600 }}>
                Email Address
              </label>
              <input
                id="magic-email-input"
                type="email"
                className="input"
                placeholder="you@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
              <button
                type="submit"
                id="send-magic-link-btn"
                className="btn btn-secondary"
                style={{ width: "100%" }}
                disabled={sending || !email.trim()}
              >
                <Mail size={15} />
                {sending ? "Sending link..." : "Send Magic Sign-In Link"}
              </button>
            </form>

            {combinedError && (
              <p className="form-error" role="alert">
                {combinedError}
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

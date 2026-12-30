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
    t,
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
      aria-label={t("auth.welcomeTitle")}
    >
      <div className="modal-card" style={{ maxWidth: 440 }}>
        <div className="row-between">
          <h2 style={{ fontSize: "1.25rem", display: "inline-flex", alignItems: "center", gap: 8 }}>
            <Sparkles size={18} style={{ color: "var(--accent)" }} />
            {pendingEmailLinkConfirmation
              ? emailLinkMode === "link"
                ? t("auth.confirmEmailTitle")
                : t("auth.confirmEmailTitle")
              : t("auth.welcomeTitle")}
          </h2>
          <button
            type="button"
            className="icon-btn"
            onClick={() => {
              setSentTo(null);
              setLocalError(null);
              closeSignInModal();
            }}
            aria-label={t("common.close")}
          >
            <X size={16} />
          </button>
        </div>

        {pendingEmailLinkConfirmation ? (
          <form onSubmit={handleConfirmEmail} className="stack-md">
            <p className="muted" style={{ margin: 0, fontSize: "0.88rem" }}>
              {t("auth.confirmEmailHint")}
            </p>
            <input
              id="confirm-email-link-input"
              type="email"
              className="input"
              placeholder={t("auth.emailPlaceholder")}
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
              {sending ? t("common.loading") : t("auth.completeSignIn")}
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
              <h3 style={{ margin: 0 }}>{sentTo}</h3>
              <p className="muted" style={{ margin: 0, fontSize: "0.88rem" }}>
                {t("auth.linkSent")}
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
                {t("common.back")}
              </button>
            </div>
          </div>
        ) : (
          <div className="stack-md">
            <p className="muted" style={{ margin: 0, fontSize: "0.88rem" }}>
              {t("auth.welcomeSubtitle")}
            </p>

            <button
              type="button"
              id="modal-google-signin-btn"
              className="btn btn-primary"
              style={{ width: "100%" }}
              onClick={() => void handleGoogle()}
            >
              {t("auth.continueGoogle")}
            </button>

            <div className="auth-divider">
              <span>{t("auth.orEmail")}</span>
            </div>

            <form onSubmit={handleSendLink} className="stack-sm">
              <input
                id="magic-email-input"
                type="email"
                className="input"
                placeholder={t("auth.emailPlaceholder")}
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
                {sending ? t("auth.sending") : t("auth.sendLink")}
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

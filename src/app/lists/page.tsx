"use client";

import React, { useState } from "react";
import Link from "next/link";
import { ListChecks, Plus, Users, X } from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { createSharedList } from "@/lib/firestore-actions";

export default function SharedListsPage() {
  const {
    firebaseUser,
    authLoading,
    profile,
    circleMembers,
    sharedLists,
    signInWithGoogle,
  } = useApp();

  const [showCreate, setShowCreate] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [selectedMembers, setSelectedMembers] = useState<string[]>([]);
  const [creating, setCreating] = useState(false);

  const otherMembers = circleMembers.filter((m) => m.uid !== profile?.uid);

  const toggleMember = (uid: string) => {
    setSelectedMembers((prev) =>
      prev.includes(uid) ? prev.filter((id) => id !== uid) : [...prev, uid]
    );
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !name.trim()) return;
    setCreating(true);
    try {
      await createSharedList({
        profile,
        name,
        description,
        memberIds: selectedMembers,
      });
      setName("");
      setDescription("");
      setSelectedMembers([]);
      setShowCreate(false);
    } finally {
      setCreating(false);
    }
  };

  if (!authLoading && !firebaseUser) {
    return (
      <div className="empty-state">
        <ListChecks size={30} className="muted" />
        <h1>Shared Watchlists</h1>
        <p>Sign in with Google to build collaborative watchlists with friends and family.</p>
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => void signInWithGoogle()}
        >
          Sign in with Google
        </button>
      </div>
    );
  }

  return (
    <div>
      <div className="page-header">
        <div>
          <h1>Shared Watchlists</h1>
          <p className="page-subtitle">
            Collaborative movie &amp; series queues — anyone in the list can add titles and mark
            them watched together.
          </p>
        </div>
        <button
          type="button"
          id="open-create-list-btn"
          className="btn btn-primary btn-sm"
          onClick={() => setShowCreate(true)}
        >
          <Plus size={16} /> New Shared List
        </button>
      </div>

      {sharedLists.length === 0 ? (
        <div className="empty-state">
          <ListChecks size={30} className="muted" />
          <h3>No shared lists yet</h3>
          <p>
            Create a list like &ldquo;Friday Movie Night&rdquo; or &ldquo;Watch Together&rdquo; and
            invite anyone from your circle.
          </p>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => setShowCreate(true)}
          >
            <Plus size={15} /> Create Your First List
          </button>
        </div>
      ) : (
        <div className="up-next-grid">
          {sharedLists.map((list) => {
            const members = list.memberIds
              .map((uid) => circleMembers.find((m) => m.uid === uid))
              .filter(Boolean);
            return (
              <Link
                key={list.id}
                href={`/lists/${list.id}`}
                className="surface-card stack-sm"
                style={{ transition: "transform 0.16s ease, border-color 0.16s ease" }}
              >
                <div className="row-between">
                  <h2 style={{ fontSize: "1.1rem" }}>{list.name}</h2>
                  <span className="status-badge tone-amber">
                    <Users size={12} /> {list.memberIds.length}
                  </span>
                </div>
                {list.description && (
                  <p className="secondary" style={{ margin: 0, fontSize: "0.88rem" }}>
                    {list.description}
                  </p>
                )}
                <div className="row-wrap" style={{ marginTop: "auto", paddingTop: 6 }}>
                  {members.map((m) =>
                    m ? (
                      <span
                        key={m.uid}
                        className="genre-chip"
                        style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
                      >
                        {m.displayName}
                      </span>
                    ) : null
                  )}
                </div>
              </Link>
            );
          })}
        </div>
      )}

      {showCreate && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Create shared list">
          <div className="modal-card">
            <div className="row-between">
              <h2 style={{ fontSize: "1.2rem" }}>New Shared Watchlist</h2>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setShowCreate(false)}
                aria-label="Close modal"
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleCreate} className="stack-md">
              <div className="stack-sm" style={{ gap: 6 }}>
                <label htmlFor="shared-list-name" style={{ fontSize: "0.85rem", fontWeight: 600 }}>
                  List Name
                </label>
                <input
                  id="shared-list-name"
                  className="input"
                  placeholder="e.g., Weekend Movies Together"
                  value={name}
                  maxLength={100}
                  onChange={(e) => setName(e.target.value)}
                  required
                />
              </div>

              <div className="stack-sm" style={{ gap: 6 }}>
                <label htmlFor="shared-list-desc" style={{ fontSize: "0.85rem", fontWeight: 600 }}>
                  Description (optional)
                </label>
                <textarea
                  id="shared-list-desc"
                  className="textarea"
                  placeholder="What are we queueing here?"
                  value={description}
                  maxLength={500}
                  onChange={(e) => setDescription(e.target.value)}
                />
              </div>

              <div className="stack-sm" style={{ gap: 8 }}>
                <div style={{ fontSize: "0.85rem", fontWeight: 600 }}>
                  Include Circle Members
                </div>
                {otherMembers.length === 0 ? (
                  <p className="muted" style={{ margin: 0, fontSize: "0.84rem" }}>
                    You can invite friends from the Circle tab and add them to this list anytime.
                  </p>
                ) : (
                  <div className="stack-sm" style={{ gap: 6 }}>
                    {otherMembers.map((member) => (
                      <label key={member.uid} className="checkbox-row">
                        <input
                          type="checkbox"
                          checked={selectedMembers.includes(member.uid)}
                          onChange={() => toggleMember(member.uid)}
                        />
                        <span>{member.displayName}</span>
                      </label>
                    ))}
                  </div>
                )}
              </div>

              <div className="modal-actions">
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => setShowCreate(false)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  id="submit-create-list-btn"
                  className="btn btn-primary"
                  disabled={creating || !name.trim()}
                >
                  {creating ? "Creating..." : "Create List"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

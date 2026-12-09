"use client";
import { useEffect, useState } from "react";
import { MessageSquare, ShieldCheck } from "lucide-react";
import { PortalBrand, portalBrandStyle } from "@/components/portal-brand";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/browser-api";
import type { WorkspaceBranding } from "@/lib/branding-model";
import { decryptJson, encryptJson, importLinkKey } from "@/lib/crypto-vault";
import type { SectionComment } from "@/lib/review-model";

type ReviewResponseData = {
  decision: string;
  comments: string;
  section_comments?: SectionComment[];
  encryption_version?: number;
  encrypted_payload?: string | null;
  iv?: string | null;
  name: string;
};

type Review = {
  title: string;
  brief: {
    overview: string;
    scope: { text: string }[];
    deliverables: { text: string }[];
    requirements: { text: string }[];
    customSections?: { key: string; label: string; items: { text: string }[] }[];
    openQuestions: string[];
  };
  versionDate: string;
  expiresAt: string;
  branding?: WorkspaceBranding | null;
  encrypted?: boolean;
  response: ReviewResponseData | null;
};

type RawReviewApiResponse =
  | Review
  | {
      encryptionVersion: 1;
      encryptedBriefPayload: string;
      encryptedBriefIv: string;
      versionDate: string;
      expiresAt: string;
      branding?: WorkspaceBranding | null;
      response: ReviewResponseData | null;
    };

function commentKey(section: string, itemIndex: number | null) {
  return `${section}:${itemIndex === null ? "section" : itemIndex}`;
}

export default function ReviewPage() {
  const [token, setToken] = useState("");
  const [linkKeyParam, setLinkKeyParam] = useState("");
  const [data, setData] = useState<Review | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [decision, setDecision] = useState("approved");
  const [draftComments, setDraftComments] = useState<Record<string, SectionComment>>({});
  const [openEditor, setOpenEditor] = useState<string | null>(null);

  async function loadReview(t: string, k: string): Promise<Review> {
    const raw = await api<RawReviewApiResponse>("review/read", "POST", { token: t });
    if ("encryptionVersion" in raw && raw.encryptionVersion === 1) {
      if (!k) {
        throw new Error(
          "This end-to-end encrypted review link is missing its decryption key. Ask the agency for the full link.",
        );
      }
      const key = await importLinkKey(k);
      const decrypted = await decryptJson<{
        title: string;
        brief: Review["brief"];
      }>(key, {
        ciphertext: raw.encryptedBriefPayload,
        iv: raw.encryptedBriefIv,
      });
      let resolvedResponse = raw.response;
      if (
        resolvedResponse &&
        resolvedResponse.encryption_version === 1 &&
        resolvedResponse.encrypted_payload &&
        resolvedResponse.iv
      ) {
        const decResp = await decryptJson<{
          comments: string;
          section_comments: SectionComment[];
        }>(key, {
          ciphertext: resolvedResponse.encrypted_payload,
          iv: resolvedResponse.iv,
        });
        resolvedResponse = {
          ...resolvedResponse,
          comments: decResp.comments || "",
          section_comments: decResp.section_comments || [],
        };
      }
      return {
        title: decrypted.title,
        brief: decrypted.brief,
        versionDate: raw.versionDate,
        expiresAt: raw.expiresAt,
        branding: raw.branding,
        encrypted: true,
        response: resolvedResponse,
      };
    }
    return raw as Review;
  }

  useEffect(() => {
    const hashParams = new URLSearchParams(window.location.hash.slice(1));
    const t = hashParams.get("token") || "";
    const k = hashParams.get("k") || "";
    setToken(t);
    setLinkKeyParam(k);
    if (!t) {
      setError(
        "This review link is incomplete. Ask the agency for a new link.",
      );
      return;
    }
    loadReview(t, k)
      .then(setData)
      .catch((e) => setError((e as Error).message));
  }, []);

  function updateSectionComment(
    section: string,
    sectionLabel: string,
    itemIndex: number | null,
    itemExcerpt: string,
    value: string,
  ) {
    const key = commentKey(section, itemIndex);
    setDraftComments((prev) => {
      const next = { ...prev };
      if (!value.trim() && openEditor !== key) {
        delete next[key];
      } else {
        next[key] = {
          section,
          sectionLabel,
          itemIndex,
          itemExcerpt: itemExcerpt.slice(0, 200),
          comment: value,
        };
      }
      return next;
    });
  }

  function removeSectionComment(key: string) {
    setDraftComments((prev) => {
      const next = { ...prev };
      delete next[key];
      return next;
    });
    if (openEditor === key) setOpenEditor(null);
  }

  const activeSectionComments = Object.values(draftComments).filter((c) =>
    c.comment.trim(),
  );

  function renderItemCommentControl(
    section: string,
    sectionLabel: string,
    itemIndex: number | null,
    itemExcerpt: string,
  ) {
    if (!data) return null;
    const key = commentKey(section, itemIndex);
    if (data.response) {
      const saved = (data.response.section_comments || []).filter(
        (c) => c.section === section && c.itemIndex === itemIndex,
      );
      if (!saved.length) return null;
      return (
        <div className="section-comment-saved">
          {saved.map((c, idx) => (
            <p className="small" key={idx}>
              <strong>Client note:</strong> {c.comment}
            </p>
          ))}
        </div>
      );
    }

    const existing = draftComments[key];
    const isOpen = openEditor === key;
    return (
      <div className="section-comment-wrap">
        <div className="row" style={{ gap: 8 }}>
          <button
            type="button"
            className="section-comment-trigger"
            onClick={() => setOpenEditor(isOpen ? null : key)}
          >
            <MessageSquare size={12} aria-hidden="true" />
            {existing?.comment.trim()
              ? isOpen
                ? "Hide comment"
                : "Edit comment"
              : isOpen
                ? "Cancel"
                : "Add comment"}
          </button>
          {existing?.comment.trim() && !isOpen && (
            <span className="section-comment-pill">Note attached</span>
          )}
        </div>
        {isOpen && (
          <div className="section-comment-box stack" style={{ gap: 8 }}>
            <textarea
              className="textarea"
              rows={2}
              maxLength={1500}
              aria-label={`Comment on ${sectionLabel}`}
              placeholder={`Add feedback on ${sectionLabel.toLowerCase()}…`}
              value={existing?.comment || ""}
              onChange={(e) =>
                updateSectionComment(
                  section,
                  sectionLabel,
                  itemIndex,
                  itemExcerpt,
                  e.target.value,
                )
              }
            />
            <div className="row between">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setOpenEditor(null)}
              >
                Done
              </Button>
              {existing && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => removeSectionComment(key)}
                >
                  Remove
                </Button>
              )}
            </div>
          </div>
        )}
      </div>
    );
  }

  async function respond(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!data) return;
    const fields = Object.fromEntries(new FormData(e.currentTarget));
    setBusy(true);
    setError("");
    try {
      const sectionComments = activeSectionComments.map((c) => ({
        ...c,
        comment: c.comment.trim(),
      }));
      const rawComments = String(fields.comments || "");
      if (data.encrypted && linkKeyParam) {
        if (
          fields.decision === "changes_requested" &&
          !rawComments.trim() &&
          !sectionComments.length
        ) {
          throw new Error("Describe the changes you need or add a section comment.");
        }
        const key = await importLinkKey(linkKeyParam);
        const encrypted = await encryptJson(key, {
          comments: rawComments,
          section_comments: sectionComments,
        });
        const response = await api<ReviewResponseData>(
          "review/respond",
          "POST",
          {
            name: fields.name,
            email: fields.email,
            decision: fields.decision,
            token,
            comments: "",
            encryptedPayload: encrypted.ciphertext,
            iv: encrypted.iv,
          },
        );
        setData({
          ...data,
          response: {
            ...response,
            comments: rawComments,
            section_comments: sectionComments,
          },
        });
      } else {
        const response = await api<NonNullable<Review["response"]>>(
          "review/respond",
          "POST",
          { ...fields, token, sectionComments },
        );
        setData({ ...data, response });
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="review-page ph-no-capture" style={portalBrandStyle(data?.branding)}>
      <header className="review-header">
        <PortalBrand branding={data?.branding} />
        <div className="row" style={{ gap: 10 }}>
          {data?.encrypted && (
            <span className="vault-pill unlocked">
              <ShieldCheck size={12} aria-hidden="true" /> End-to-End Encrypted
            </span>
          )}
          <span>CLIENT REVIEW</span>
        </div>
      </header>
      {error && !data && (
        <section className="card stack review-error" role="alert">
          <span className="eyebrow">CLIENT REVIEW</span>
          <h1>This brief isn’t available.</h1>
          <p>{error}</p>
          <p className="muted small">
            The agency can send a fresh link if this one has expired or been
            revoked.
          </p>
          {token && !data && (
            <Button
              variant="outline"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                setError("");
                try {
                  setData(await loadReview(token, linkKeyParam));
                } catch (error) {
                  setError((error as Error).message);
                } finally {
                  setBusy(false);
                }
              }}
            >
              Try opening again
            </Button>
          )}
        </section>
      )}
      {error && data && (
        <p className="notice error" role="alert">
          {error}
        </p>
      )}
      {!data && !error && (
        <p className="muted loading" style={{ marginTop: 30 }}>
          Opening your brief…
        </p>
      )}
      {data && (
        <>
          <div className="review-title">
            <span className="eyebrow">A SHARED PROJECT BRIEF</span>
            <h1>{data.title}</h1>
            <p className="muted small">
              Brief saved {new Date(data.versionDate).toLocaleString()} · Link
              expires {new Date(data.expiresAt).toLocaleDateString()}
            </p>
          </div>
          <article className="card stack review-document">
            <h2>Project brief</h2>
            <p style={{ whiteSpace: "pre-wrap" }}>{data.brief.overview}</p>
            {renderItemCommentControl("overview", "Overview", null, data.brief.overview)}
            {(["scope", "deliverables", "requirements"] as const).map((k) => {
              const label = k[0].toUpperCase() + k.slice(1);
              return (
                <section key={k}>
                  <h3>{label}</h3>
                  {data.brief[k].length ? (
                    <ul className="review-items">
                      {data.brief[k].map((x, i) => (
                        <li key={i}>
                          <div>{x.text}</div>
                          {renderItemCommentControl(k, label, i, x.text)}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="muted small">Not specified.</p>
                  )}
                </section>
              );
            })}
            {(data.brief.customSections || []).map((section) => (
              <section key={section.key}>
                <h3>{section.label}</h3>
                {section.items.length ? (
                  <ul className="review-items">
                    {section.items.map((x, i) => (
                      <li key={i}>
                        <div>{x.text}</div>
                        {renderItemCommentControl(
                          `custom:${section.key}`,
                          section.label,
                          i,
                          x.text,
                        )}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="muted small">Not specified.</p>
                )}
              </section>
            ))}
            <section>
              <h3>Open questions</h3>
              {data.brief.openQuestions.length ? (
                <ul className="review-items">
                  {data.brief.openQuestions.map((q, i) => (
                    <li key={i}>
                      <div>{q}</div>
                      {renderItemCommentControl("openQuestions", "Open questions", i, q)}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="muted small">None listed.</p>
              )}
            </section>
          </article>
          <section className="card stack review-response">
            {data.response ? (
              <>
                <h2>
                  {data.response.decision === "approved"
                    ? "Brief approved"
                    : "Changes requested"}
                </h2>
                <p>Response recorded from {data.response.name}.</p>
                {data.response.comments && (
                  <p style={{ whiteSpace: "pre-wrap" }}>
                    {data.response.comments}
                  </p>
                )}
                {data.response.section_comments &&
                  data.response.section_comments.length > 0 && (
                    <div className="stack" style={{ gap: 8 }}>
                      <strong className="small">Section comments:</strong>
                      <ul className="section-comments-list">
                        {data.response.section_comments.map((sc, idx) => (
                          <li key={idx} className="small">
                            <strong>{sc.sectionLabel}</strong>
                            {sc.itemExcerpt ? ` ("${sc.itemExcerpt}")` : ""}:{" "}
                            {sc.comment}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                <p className="small muted">
                  This response applies to this brief version only. Contact the
                  agency if you need to change your response.
                </p>
              </>
            ) : (
              <>
                <h2>Does this reflect your conversation?</h2>
                <p className="muted small">
                  You are reviewing this saved brief only. Anyone holding this
                  link can respond; the name and email below are self-reported,
                  not verified identity or an electronic signature.
                </p>
                {activeSectionComments.length > 0 && (
                  <div className="notice small">
                    <strong>
                      {activeSectionComments.length} section comment
                      {activeSectionComments.length === 1 ? "" : "s"} attached:
                    </strong>
                    <ul className="section-comments-list" style={{ marginTop: 6 }}>
                      {activeSectionComments.map((sc) => (
                        <li key={commentKey(sc.section, sc.itemIndex)}>
                          <strong>{sc.sectionLabel}</strong>: {sc.comment}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                <form className="stack" onSubmit={(e) => void respond(e)}>
                  <div className="form-grid">
                    <label className="label">
                      Your name
                      <input
                        className="input"
                        name="name"
                        autoComplete="name"
                        required
                        maxLength={150}
                      />
                    </label>
                    <label className="label">
                      Email
                      <input
                        className="input"
                        type="email"
                        name="email"
                        autoComplete="email"
                        required
                        maxLength={254}
                      />
                    </label>
                  </div>
                  <label className="label">
                    Your response
                    <select
                      name="decision"
                      required
                      value={decision}
                      onChange={(event) => setDecision(event.target.value)}
                    >
                      <option value="approved">Approve this brief</option>
                      <option value="changes_requested">Request changes</option>
                    </select>
                  </label>
                  <label className="label">
                    Overall comments
                    <textarea
                      className="textarea"
                      name="comments"
                      required={
                        decision === "changes_requested" &&
                        activeSectionComments.length === 0
                      }
                      maxLength={5000}
                      placeholder={
                        activeSectionComments.length > 0
                          ? "Optional summary note (you already added section comments above)."
                          : "Describe any changes needed. Required when requesting changes."
                      }
                    />
                  </label>
                  <Button disabled={busy}>
                    {busy ? "Saving response…" : "Submit response"}
                  </Button>
                </form>
              </>
            )}
          </section>
        </>
      )}
      <footer className="review-footer">
        {data?.branding?.footer_note ? `${data.branding.footer_note} · ` : ""}
        Only this saved brief is shared with you. Your response belongs to this
        version.
      </footer>
    </main>
  );
}

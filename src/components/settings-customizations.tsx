"use client";
import { useRef, useState } from "react";
import { Palette, Plus, Trash2, FileText } from "lucide-react";
import { Button } from "./ui/button";
import { PortalBrand, portalBrandStyle } from "./portal-brand";
import { api } from "@/lib/browser-api";
import type { WorkspaceBranding } from "@/lib/branding-model";
import {
  templatePresets,
  toTemplateKey,
  type BriefSectionDef,
  type IntakeQuestionDef,
  type TemplateInput,
  type WorkspaceTemplate,
} from "@/lib/template-model";

export function PortalBrandingCard({
  branding,
  isAdmin,
  refresh,
}: {
  branding: WorkspaceBranding | null;
  isAdmin: boolean;
  refresh: () => Promise<void>;
}) {
  const [displayName, setDisplayName] = useState(branding?.display_name || "");
  const [logoUrl, setLogoUrl] = useState(branding?.logo_url || "");
  const [accentColor, setAccentColor] = useState(branding?.accent_color || "#111111");
  const [footerNote, setFooterNote] = useState(branding?.footer_note || "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const preview: WorkspaceBranding = {
    display_name: displayName,
    logo_url: logoUrl,
    accent_color: /^#[0-9a-fA-F]{6}$/.test(accentColor) ? accentColor : "#111111",
    footer_note: footerNote,
  };

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api("branding", "PATCH", {
        display_name: displayName,
        logo_url: logoUrl,
        accent_color: accentColor,
        footer_note: footerNote,
      });
      await refresh();
      setNotice("Client portal branding saved.");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card stack">
      <div className="row between">
        <div>
          <h2 className="row" style={{ gap: 8 }}>
            <Palette size={18} aria-hidden="true" /> Client portal branding
          </h2>
          <p className="muted small">
            Customize the agency name, logo, accent color, and footer shown on external client review, intake, and PDF exports.
          </p>
        </div>
      </div>

      <div className="branding-preview" style={portalBrandStyle(preview)}>
        <div className="row between">
          <PortalBrand branding={preview} />
          <span className="badge" style={{ background: "var(--primary)", color: "var(--primary-foreground)" }}>
            CLIENT REVIEW
          </span>
        </div>
        <p className="small muted" style={{ marginTop: 10 }}>
          {footerNote || "Only this saved brief is shared with you. Your response belongs to this version."}
        </p>
      </div>

      {error && (
        <p className="notice error" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="notice success" role="status">
          {notice}
        </p>
      )}

      {!isAdmin ? (
        <p className="small muted">Ask a workspace admin to update client portal branding.</p>
      ) : (
        <form className="stack" onSubmit={(e) => void save(e)}>
          <div className="form-grid">
            <label className="label">
              Agency display name
              <input
                className="input"
                maxLength={120}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="e.g. Northstar Digital"
              />
            </label>
            <label className="label">
              Logo URL (HTTPS)
              <input
                className="input"
                type="url"
                maxLength={500}
                value={logoUrl}
                onChange={(e) => setLogoUrl(e.target.value)}
                placeholder="https://example.com/logo.png"
              />
            </label>
          </div>
          <div className="form-grid">
            <div className="label">
              <label htmlFor="portal-accent-hex">Accent color</label>
              <div className="row" style={{ gap: 8 }}>
                <input
                  type="color"
                  aria-label="Accent color picker"
                  value={/^#[0-9a-fA-F]{6}$/.test(accentColor) ? accentColor : "#111111"}
                  onChange={(e) => setAccentColor(e.target.value)}
                  style={{ width: 44, height: 38, padding: 2, border: "1px solid var(--border)", borderRadius: 4, background: "#fff" }}
                />
                <input
                  id="portal-accent-hex"
                  className="input"
                  aria-label="Accent hex color"
                  maxLength={7}
                  value={accentColor}
                  onChange={(e) => setAccentColor(e.target.value)}
                  placeholder="#111111"
                />
              </div>
            </div>
            <label className="label">
              Portal &amp; PDF footer note
              <input
                className="input"
                maxLength={300}
                value={footerNote}
                onChange={(e) => setFooterNote(e.target.value)}
                placeholder="e.g. Prepared by Northstar Digital · hello@northstar.studio"
              />
            </label>
          </div>
          <div className="row">
            <Button disabled={busy}>{busy ? "Saving…" : "Save branding"}</Button>
          </div>
        </form>
      )}
    </section>
  );
}

type DraftSection = BriefSectionDef & { _uid: string; _lockedKey?: boolean };
type DraftQuestion = IntakeQuestionDef & { _uid: string; _lockedKey?: boolean };
type DraftTemplate = Omit<TemplateInput, "brief_sections" | "intake_questions"> & {
  brief_sections: DraftSection[];
  intake_questions: DraftQuestion[];
};

const emptyDraft = (): DraftTemplate => ({
  name: "",
  description: "",
  brief_sections: [],
  intake_questions: [],
  is_default: false,
});

function uniqueTemplateKey(
  baseLabel: string,
  fallbackPrefix: string,
  usedKeys: Set<string>,
): string {
  const base = toTemplateKey(baseLabel, fallbackPrefix);
  if (!usedKeys.has(base)) return base;
  for (let n = 2; n < 100; n++) {
    const suffix = `_${n}`;
    const candidate = `${base.slice(0, 40 - suffix.length)}${suffix}`;
    if (!usedKeys.has(candidate)) return candidate;
  }
  return base;
}

export function WorkspaceTemplatesCard({
  templates,
  isAdmin,
  refresh,
}: {
  templates: WorkspaceTemplate[];
  isAdmin: boolean;
  refresh: () => Promise<void>;
}) {
  const uidCounter = useRef(0);
  const nextUid = () => `tpl_${++uidCounter.current}`;
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<DraftTemplate>(emptyDraft);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  function loadTemplate(t: WorkspaceTemplate) {
    setEditingId(t.id);
    setDraft({
      name: t.name,
      description: t.description,
      brief_sections: t.brief_sections.map((s) => ({ ...s, _uid: nextUid(), _lockedKey: true })),
      intake_questions: t.intake_questions.map((q) => ({ ...q, _uid: nextUid(), _lockedKey: true })),
      is_default: t.is_default,
    });
    setError("");
    setNotice("");
  }

  function applyPreset(preset: TemplateInput) {
    setEditingId(null);
    setDraft({
      ...structuredClone(preset),
      brief_sections: preset.brief_sections.map((s) => ({ ...s, _uid: nextUid() })),
      intake_questions: preset.intake_questions.map((q) => ({ ...q, _uid: nextUid() })),
    });
    setError("");
    setNotice(`Loaded "${preset.name}" starter. Review and save to add it.`);
  }

  function addSection() {
    if (draft.brief_sections.length >= 6) return;
    setDraft((prev) => {
      const used = new Set(prev.brief_sections.map((s) => s.key));
      const key = uniqueTemplateKey("", `section_${prev.brief_sections.length + 1}`, used);
      return {
        ...prev,
        brief_sections: [
          ...prev.brief_sections,
          { _uid: nextUid(), key, label: "", guidance: "" },
        ],
      };
    });
  }

  function addQuestion() {
    if (draft.intake_questions.length >= 8) return;
    setDraft((prev) => {
      const used = new Set(prev.intake_questions.map((q) => q.key));
      const key = uniqueTemplateKey("", `question_${prev.intake_questions.length + 1}`, used);
      return {
        ...prev,
        intake_questions: [
          ...prev.intake_questions,
          { _uid: nextUid(), key, label: "", hint: "", required: false },
        ],
      };
    });
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const usedSectionKeys = new Set<string>();
      const normalizedSections: BriefSectionDef[] = draft.brief_sections.map((s, i) => {
        const { _uid: _, _lockedKey: __, ...rest } = s;
        const key = s._lockedKey && !usedSectionKeys.has(s.key)
          ? s.key
          : uniqueTemplateKey(s.key || s.label, `section_${i + 1}`, usedSectionKeys);
        usedSectionKeys.add(key);
        return { ...rest, key };
      });
      const usedQuestionKeys = new Set<string>();
      const normalizedQuestions: IntakeQuestionDef[] = draft.intake_questions.map((q, i) => {
        const { _uid: _, _lockedKey: __, ...rest } = q;
        const key = q._lockedKey && !usedQuestionKeys.has(q.key)
          ? q.key
          : uniqueTemplateKey(q.key || q.label, `question_${i + 1}`, usedQuestionKeys);
        usedQuestionKeys.add(key);
        return { ...rest, key };
      });
      const payload = {
        ...draft,
        brief_sections: normalizedSections,
        intake_questions: normalizedQuestions,
      };
      if (editingId) {
        await api(`templates/${editingId}`, "PATCH", payload);
        setNotice("Template updated.");
      } else {
        await api("templates", "POST", payload);
        setNotice("Template created.");
      }
      setEditingId(null);
      setDraft(emptyDraft());
      await refresh();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api(`templates/${id}`, "DELETE");
      if (editingId === id) {
        setEditingId(null);
        setDraft(emptyDraft());
      }
      await refresh();
      setNotice("Template deleted.");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card stack">
      <div>
        <h2 className="row" style={{ gap: 8 }}>
          <FileText size={18} aria-hidden="true" /> Brief &amp; intake templates
        </h2>
        <p className="muted small">
          Define reusable brief sections and custom intake questions for different service lines (Brand Design, Web Build, Paid Media).
        </p>
      </div>

      {templates.length > 0 ? (
        <div className="stack" style={{ gap: 8 }}>
          {templates.map((t) => (
            <div className="list-item row between" key={t.id}>
              <div>
                <div className="row" style={{ gap: 8 }}>
                  <strong>{t.name}</strong>
                  {t.is_default && <span className="badge ready">Default</span>}
                </div>
                <p className="small muted">
                  {t.description || "Custom template"} · {t.brief_sections.length} brief section{t.brief_sections.length === 1 ? "" : "s"} · {t.intake_questions.length} intake question{t.intake_questions.length === 1 ? "" : "s"}
                </p>
              </div>
              {isAdmin && (
                <div className="row" style={{ gap: 6 }}>
                  <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => loadTemplate(t)}>
                    Edit
                  </Button>
                  <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => void remove(t.id)} aria-label={`Delete ${t.name}`}>
                    <Trash2 size={14} />
                  </Button>
                </div>
              )}
            </div>
          ))}
        </div>
      ) : (
        <p className="notice small">No custom templates yet. Load a starter preset or create your own below.</p>
      )}

      {error && (
        <p className="notice error" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="notice success" role="status">
          {notice}
        </p>
      )}

      {!isAdmin ? (
        <p className="small muted">Ask a workspace admin to create or edit templates.</p>
      ) : (
        <form className="template-editor stack" onSubmit={(e) => void save(e)}>
          <div className="row between">
            <h3>{editingId ? "Edit template" : "Create template"}</h3>
            <div className="row" style={{ gap: 6 }}>
              {templatePresets.map((preset) => (
                <Button
                  key={preset.name}
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => applyPreset(preset)}
                >
                  {preset.name}
                </Button>
              ))}
            </div>
          </div>

          <div className="form-grid">
            <label className="label">
              Template name
              <input
                className="input"
                required
                maxLength={120}
                value={draft.name}
                onChange={(e) => setDraft((p) => ({ ...p, name: e.target.value }))}
                placeholder="e.g. Web & Product Build"
              />
            </label>
            <label className="label">
              Description
              <input
                className="input"
                maxLength={500}
                value={draft.description}
                onChange={(e) => setDraft((p) => ({ ...p, description: e.target.value }))}
                placeholder="Optional short note for the team"
              />
            </label>
          </div>

          <label className="check">
            <input
              type="checkbox"
              checked={draft.is_default}
              onChange={(e) => setDraft((p) => ({ ...p, is_default: e.target.checked }))}
            />
            Set as workspace default for new projects
          </label>

          <div className="stack" style={{ gap: 10 }}>
            <div className="row between">
              <strong>Custom brief sections ({draft.brief_sections.length}/6)</strong>
              <Button type="button" size="sm" variant="outline" disabled={draft.brief_sections.length >= 6} onClick={addSection}>
                <Plus size={13} /> Add section
              </Button>
            </div>
            {draft.brief_sections.map((section, idx) => (
              <div className="card stack" style={{ gap: 10, padding: 14 }} key={section._uid}>
                <div className="form-grid">
                  <label className="label">
                    Section title
                    <input
                      className="input"
                      required
                      maxLength={120}
                      value={section.label}
                      onChange={(e) => {
                        const label = e.target.value;
                        setDraft((p) => {
                          const others = new Set(
                            p.brief_sections.filter((s) => s._uid !== section._uid).map((s) => s.key),
                          );
                          return {
                            ...p,
                            brief_sections: p.brief_sections.map((s) =>
                              s._uid === section._uid
                                ? {
                                    ...s,
                                    label,
                                    key: s._lockedKey
                                      ? s.key
                                      : uniqueTemplateKey(label, `section_${idx + 1}`, others),
                                  }
                                : s,
                            ),
                          };
                        });
                      }}
                      placeholder="e.g. Technical stack & integrations"
                    />
                  </label>
                  <label className="label">
                    AI guidance
                    <input
                      className="input"
                      maxLength={500}
                      value={section.guidance}
                      onChange={(e) =>
                        setDraft((p) => ({
                          ...p,
                          brief_sections: p.brief_sections.map((s, i) =>
                            i === idx ? { ...s, guidance: e.target.value } : s,
                          ),
                        }))
                      }
                      placeholder="What should be extracted into this section?"
                    />
                  </label>
                </div>
                <div className="row between">
                  <span className="small muted">Key: {section.key}</span>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() =>
                      setDraft((p) => ({
                        ...p,
                        brief_sections: p.brief_sections.filter((_, i) => i !== idx),
                      }))
                    }
                  >
                    Remove
                  </Button>
                </div>
              </div>
            ))}
          </div>

          <div className="stack" style={{ gap: 10 }}>
            <div className="row between">
              <strong>Custom intake questions ({draft.intake_questions.length}/8)</strong>
              <Button type="button" size="sm" variant="outline" disabled={draft.intake_questions.length >= 8} onClick={addQuestion}>
                <Plus size={13} /> Add question
              </Button>
            </div>
            {draft.intake_questions.map((question, idx) => (
              <div className="card stack" style={{ gap: 10, padding: 14 }} key={question._uid}>
                <div className="form-grid">
                  <label className="label">
                    Question label
                    <input
                      className="input"
                      required
                      maxLength={120}
                      value={question.label}
                      onChange={(e) => {
                        const label = e.target.value;
                        setDraft((p) => {
                          const others = new Set(
                            p.intake_questions.filter((q) => q._uid !== question._uid).map((q) => q.key),
                          );
                          return {
                            ...p,
                            intake_questions: p.intake_questions.map((q) =>
                              q._uid === question._uid
                                ? {
                                    ...q,
                                    label,
                                    key: q._lockedKey
                                      ? q.key
                                      : uniqueTemplateKey(label, `question_${idx + 1}`, others),
                                  }
                                : q,
                            ),
                          };
                        });
                      }}
                      placeholder="e.g. Required integrations"
                    />
                  </label>
                  <label className="label">
                    Helper hint
                    <input
                      className="input"
                      maxLength={500}
                      value={question.hint}
                      onChange={(e) =>
                        setDraft((p) => ({
                          ...p,
                          intake_questions: p.intake_questions.map((q, i) =>
                            i === idx ? { ...q, hint: e.target.value } : q,
                          ),
                        }))
                      }
                      placeholder="Guidance shown to the client"
                    />
                  </label>
                </div>
                <div className="row between">
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={question.required}
                      onChange={(e) =>
                        setDraft((p) => ({
                          ...p,
                          intake_questions: p.intake_questions.map((q, i) =>
                            i === idx ? { ...q, required: e.target.checked } : q,
                          ),
                        }))
                      }
                    />
                    Required on intake form
                  </label>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() =>
                      setDraft((p) => ({
                        ...p,
                        intake_questions: p.intake_questions.filter((_, i) => i !== idx),
                      }))
                    }
                  >
                    Remove
                  </Button>
                </div>
              </div>
            ))}
          </div>

          <div className="row">
            <Button disabled={busy}>
              {busy ? "Saving…" : editingId ? "Save template" : "Create template"}
            </Button>
            {editingId && (
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  setEditingId(null);
                  setDraft(emptyDraft());
                }}
              >
                Cancel edit
              </Button>
            )}
          </div>
        </form>
      )}
    </section>
  );
}

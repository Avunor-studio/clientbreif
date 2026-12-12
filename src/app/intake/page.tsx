"use client";
import { useCallback, useEffect, useState } from "react";
import { ShieldCheck } from "lucide-react";
import { PortalBrand, portalBrandStyle } from "@/components/portal-brand";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/browser-api";
import { encryptJson, importLinkKey } from "@/lib/crypto-vault";
import { intakeFields, intakeLabels, type IntakeAnswers } from "@/lib/intake-model";
import type { WorkspaceBranding } from "@/lib/branding-model";
import type { IntakeQuestionDef } from "@/lib/template-model";

type Invite = {
  projectName: string;
  expiresAt: string;
  submitted: boolean;
  encrypted?: boolean;
  branding?: WorkspaceBranding | null;
  customQuestions?: IntakeQuestionDef[];
};
const hints: Record<keyof IntakeAnswers, string> = {
  goals: "What should this project achieve? How will you know it worked?",
  audience: "Who is this for, and what do they need?",
  deliverables: "What would you like the agency to create or deliver?",
  budget: "An approved budget or a range, including the currency. Leave blank if undecided.",
  timeline: "Key dates, launch targets, or dependencies. Leave blank if undecided.",
  references: "Paste links to your brand guide, existing assets, or examples. Only share links you have permission to share; files are not uploaded here.",
  decisionMaker: "Who will review the work and make the final decision?",
};
export default function IntakePage() {
  const [token, setToken] = useState("");
  const [linkKeyParam, setLinkKeyParam] = useState("");
  const [invite, setInvite] = useState<Invite | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const load = useCallback(async (value: string, keyParam: string) => {
    setError("");
    if (!/^[a-f0-9]{64}$/.test(value)) { setError("This link is incomplete. Ask the agency for a new intake link."); return; }
    setBusy(true);
    try {
      const next = await api<Invite>("intake/read", "POST", { token: value });
      if (next.encrypted && !keyParam) {
        setError("This end-to-end encrypted intake link is missing its decryption key. Ask the agency for the full link.");
        return;
      }
      if (next.encrypted && keyParam) {
        await importLinkKey(keyParam);
      }
      setInvite(next);
    }
    catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }, []);
  useEffect(() => {
    const hashParams = new URLSearchParams(window.location.hash.slice(1));
    const value = hashParams.get("token") || "";
    const k = hashParams.get("k") || "";
    setToken(value);
    setLinkKeyParam(k);
    void load(value, k);
  }, [load]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!invite) return;
    const form = new FormData(event.currentTarget);
    const customAnswers = Object.fromEntries(
      (invite.customQuestions || []).map((q) => [q.key, String(form.get(`custom:${q.key}`) || "").trim()]),
    );
    const answers = Object.fromEntries(
      intakeFields.map((key) => [key, String(form.get(key) || "").trim()]),
    );
    if (!answers.goals || !answers.deliverables) {
      setError("Please fill in Goals & success measures and Requested deliverables.");
      return;
    }
    const missingCustom = (invite.customQuestions || []).find(
      (q) => q.required && !customAnswers[q.key],
    );
    if (missingCustom) {
      setError(`${missingCustom.label} is required.`);
      return;
    }
    setBusy(true); setError("");
    try {
      if (invite.encrypted) {
        if (!linkKeyParam) {
          throw new Error("Missing encryption key in intake link. Ask the agency for the full link.");
        }
        const key = await importLinkKey(linkKeyParam);
        const enc = await encryptJson(key, {
          answers,
          custom_answers: customAnswers,
        });
        await api("intake/submit", "POST", {
          token,
          name: form.get("name"),
          email: form.get("email"),
          consent: form.get("consent") === "on",
          encryptedPayload: enc.ciphertext,
          iv: enc.iv,
        });
      } else {
        await api("intake/submit", "POST", {
          token,
          name: form.get("name"),
          email: form.get("email"),
          consent: form.get("consent") === "on",
          answers,
          ...(invite.customQuestions?.length ? { customAnswers } : {}),
        });
      }
      setInvite({ ...invite, submitted: true }); setDirty(false);
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  return <main className="review-page intake-page ph-no-capture" style={portalBrandStyle(invite?.branding)}>
    <header className="review-header">
      <PortalBrand branding={invite?.branding} />
      <div className="row" style={{ gap: 10 }}>
        {invite?.encrypted && (
          <span className="vault-pill unlocked">
            <ShieldCheck size={12} aria-hidden="true" /> End-to-End Encrypted
          </span>
        )}
        <span>PROJECT INTAKE</span>
      </div>
    </header>
    {error && <div className="notice error" role="alert"><p>{error}</p>{!invite && token && <Button variant="outline" disabled={busy} onClick={() => void load(token, linkKeyParam)}>Try again</Button>}</div>}
    {!invite && !error && <p role="status">Opening your intake form…</p>}
    {invite && <>
      <div className="review-title"><span className="eyebrow">BEFORE THE FIRST CONVERSATION</span><h1>{invite.projectName}</h1><p className="muted">A little context helps your agency ask better questions.</p></div>
      {invite.submitted ? <section className="card stack" role="status"><h2>Your answers are with the agency.</h2><p>Thank you. They can use your answers to prepare for your discovery call. These are requests for discussion, not an approved project scope.</p><p className="muted small">To correct an answer, contact the agency for a new form. This link accepts one submission.</p></section>
      : <form className="card stack intake-form" onSubmit={submit} onChange={() => setDirty(true)}>
        <div className="section-heading"><span className="eyebrow">01 / YOUR DETAILS</span><h2>Who’s joining the conversation?</h2></div>
        <div className="grid2"><label className="label">Your name<input className="input" name="name" autoComplete="name" required maxLength={150} /></label><label className="label">Email<input className="input" name="email" type="email" autoComplete="email" required maxLength={254} /></label></div>
        <div className="section-heading"><span className="eyebrow">02 / THE PROJECT</span><h2>Tell us what you have in mind.</h2><p className="small muted">Goals and deliverables are required. Everything else can stay undecided.</p></div>
        {intakeFields.map((key) => <label className="label" key={key} htmlFor={`intake-${key}`}>{intakeLabels[key]}{!["goals", "deliverables"].includes(key) && <span className="muted small">Optional</span>}<span className="small muted" id={`hint-${key}`}>{hints[key]}</span><textarea id={`intake-${key}`} className="textarea" aria-describedby={`hint-${key}`} name={key} maxLength={4000} required={["goals", "deliverables"].includes(key)} rows={key === "goals" || key === "deliverables" ? 4 : 3} /></label>)}
        {invite.customQuestions && invite.customQuestions.length > 0 && (
          <>
            <div className="section-heading"><span className="eyebrow">03 / AGENCY QUESTIONS</span><h2>Additional project details</h2></div>
            {invite.customQuestions.map((q) => (
              <label className="label" key={q.key} htmlFor={`intake-custom-${q.key}`}>
                {q.label}
                {!q.required && <span className="muted small">Optional</span>}
                {q.hint && <span className="small muted" id={`hint-custom-${q.key}`}>{q.hint}</span>}
                <textarea
                  id={`intake-custom-${q.key}`}
                  className="textarea"
                  aria-describedby={q.hint ? `hint-custom-${q.key}` : undefined}
                  name={`custom:${q.key}`}
                  maxLength={4000}
                  required={q.required}
                  rows={3}
                />
              </label>
            ))}
          </>
        )}
        <label className="row intake-consent"><input type="checkbox" name="consent" required /><span className="small">I agree to share these answers with the agency. They may use configured AI services to prepare a call agenda and draft a brief. I have permission to share this information.</span></label>
        <p className="small muted">Your name and email are self-reported. This is not a signature or approval. Answers remain in the agency’s project workspace. Link expires {new Date(invite.expiresAt).toLocaleDateString()}.</p>
        <div className="row between"><span className="small muted">{dirty ? "Answers not yet submitted" : "One submission per link"}</span><Button disabled={busy}>{busy ? "Submitting…" : "Send answers to agency"}</Button></div>
      </form>}
    </>}
    {invite?.branding?.footer_note && (
      <footer className="review-footer">{invite.branding.footer_note}</footer>
    )}
  </main>;
}

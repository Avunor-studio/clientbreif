import type { ReactNode } from "react";
import { ArrowUpRight, Check } from "lucide-react";

const features = [
  "Multi-language & English meeting transcription",
  "Source-cited briefs, decisions, action items & follow-ups",
  "Version diffing & cross-meeting project memory search",
  "Custom brief & intake templates per service line",
  "White-label portals, section comments & branded PDF exports",
  "Scope-change tracking against approved brief baselines",
];

export function CheckoutComingSoon() {
  return (
    <>
      <p className="muted">
        Start with a free 14-day trial in the workspace, or request monthly
        pilot access from Settings.
      </p>
      <a
        className="btn btn-primary"
        href="mailto:avunorstudio@gmail.com?subject=ClientBrief%20workspace%20plan"
      >
        Contact Avunor Studio <ArrowUpRight size={16} aria-hidden="true" />
      </a>
    </>
  );
}

export function WorkspacePlan({
  children,
  className,
}: {
  children: ReactNode;
  className: string;
}) {
  return (
    <section className={className} aria-labelledby="workspace-plan">
      <h2 id="workspace-plan">Agency workspace</h2>
      <p className="workspace-plan-rate">
        <strong>US$29</strong> per workspace per month
      </p>
      <ul className="workspace-plan-features">
        {features.map((feature) => (
          <li key={feature}>
            <Check size={16} aria-hidden="true" />
            {feature}
          </li>
        ))}
      </ul>
      <div className="workspace-plan-actions">{children}</div>
    </section>
  );
}

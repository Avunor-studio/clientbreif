import { z } from "zod";

export const templateKeySchema = z
  .string()
  .trim()
  .regex(/^[a-z][a-z0-9_]{0,39}$/, "Keys must use lowercase letters, numbers, and underscores.");

export const briefSectionDefSchema = z.object({
  key: templateKeySchema,
  label: z.string().trim().min(1).max(120),
  guidance: z.string().trim().max(500).default(""),
});

export const intakeQuestionDefSchema = z.object({
  key: templateKeySchema,
  label: z.string().trim().min(1).max(120),
  hint: z.string().trim().max(500).default(""),
  required: z.boolean().default(false),
});

export const templateInputSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    description: z.string().trim().max(500).default(""),
    brief_sections: z.array(briefSectionDefSchema).max(6).default([]),
    intake_questions: z.array(intakeQuestionDefSchema).max(8).default([]),
    is_default: z.boolean().default(false),
  })
  .refine(
    (value) =>
      new Set(value.brief_sections.map((s) => s.key)).size ===
      value.brief_sections.length,
    "Custom brief section keys must be unique.",
  )
  .refine(
    (value) =>
      new Set(value.intake_questions.map((q) => q.key)).size ===
      value.intake_questions.length,
    "Custom intake question keys must be unique.",
  );

export type BriefSectionDef = z.infer<typeof briefSectionDefSchema>;
export type IntakeQuestionDef = z.infer<typeof intakeQuestionDefSchema>;
export type TemplateInput = z.infer<typeof templateInputSchema>;

export type WorkspaceTemplate = TemplateInput & {
  id: string;
  organization_id: string;
  created_at: string;
  updated_at: string;
};

export function toTemplateKey(label: string, fallback = "item"): string {
  const slug = label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  if (!slug) return fallback;
  const prefixed = /^[a-z]/.test(slug) ? slug : `${fallback}_${slug}`;
  return prefixed.slice(0, 40);
}

export function validateCustomAnswers(
  raw: Record<string, unknown> | undefined,
  questions: IntakeQuestionDef[],
): Record<string, string> {
  const input = raw ?? {};
  const allowed = new Map(questions.map((q) => [q.key, q]));
  for (const key of Object.keys(input)) {
    if (!allowed.has(key)) {
      throw new Error(`Unknown custom intake question: ${key}.`);
    }
  }
  const normalized: Record<string, string> = {};
  for (const q of questions) {
    const value = input[q.key];
    if (value !== undefined && typeof value !== "string") {
      throw new Error(`${q.label} must be text.`);
    }
    const text = typeof value === "string" ? value.trim() : "";
    if (text.length > 4000) {
      throw new Error(`${q.label} must be 4000 characters or fewer.`);
    }
    if (q.required && !text) {
      throw new Error(`${q.label} is required.`);
    }
    if (text) normalized[q.key] = text;
  }
  if (new TextEncoder().encode(JSON.stringify(normalized)).byteLength > 32_000) {
    throw new Error("Custom intake answers exceed the maximum allowed size.");
  }
  return normalized;
}

export const templatePresets: TemplateInput[] = [
  {
    name: "Brand Identity & Design",
    description: "Tailored for visual identity, brand guidelines, and packaging engagements.",
    is_default: false,
    brief_sections: [
      {
        key: "brand_direction",
        label: "Brand positioning & aesthetic direction",
        guidance: "Tone, personality, visual references, and brand guardrails mentioned in the call.",
      },
      {
        key: "usage_channels",
        label: "Rollout channels & asset formats",
        guidance: "Print, digital, social, packaging, or guidelines formats required.",
      },
    ],
    intake_questions: [
      {
        key: "brand_adjectives",
        label: "Three words that describe the target brand feel",
        hint: "And any styles or competitors to avoid.",
        required: true,
      },
      {
        key: "existing_guidelines",
        label: "Existing brand assets we must preserve",
        hint: "Logos, fonts, legal marks, or color restrictions.",
        required: false,
      },
    ],
  },
  {
    name: "Web & Product Build",
    description: "Captures technical stack, integrations, CMS, and launch QA expectations.",
    is_default: false,
    brief_sections: [
      {
        key: "technical_architecture",
        label: "Technical stack & integrations",
        guidance: "CMS, APIs, auth, analytics, hosting, or third-party integrations stated.",
      },
      {
        key: "launch_readiness",
        label: "Migration, SEO & launch criteria",
        guidance: "Redirects, accessibility, browser targets, and handoff training needs.",
      },
    ],
    intake_questions: [
      {
        key: "current_stack",
        label: "Current website / CMS and hosting",
        hint: "Include domains, CMS, or tools you want to keep or replace.",
        required: false,
      },
      {
        key: "must_have_integrations",
        label: "Required integrations (CRM, payments, analytics)",
        hint: "List any tools the new site or app must connect with.",
        required: true,
      },
    ],
  },
  {
    name: "Paid Media & Growth",
    description: "Focuses on channel mix, KPIs, tracking readiness, and creative cadence.",
    is_default: false,
    brief_sections: [
      {
        key: "channel_mix",
        label: "Channels, targeting & conversion KPIs",
        guidance: "Ad platforms, target CPA/ROAS, geographies, and funnel stages agreed.",
      },
      {
        key: "creative_tracking",
        label: "Tracking & creative dependencies",
        guidance: "Pixels, CRM attribution, landing pages, and ad creative production ownership.",
      },
    ],
    intake_questions: [
      {
        key: "target_kpis",
        label: "Primary conversion metric and target CPA / ROAS",
        hint: "What makes this campaign successful in the first 90 days?",
        required: true,
      },
      {
        key: "ad_accounts",
        label: "Active ad accounts & analytics setup",
        hint: "Meta, Google Ads, GA4, CRM, or server-side tracking already in place.",
        required: false,
      },
    ],
  },
];

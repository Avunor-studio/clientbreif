import { z } from "zod";

export const languageModeSchema = z.enum(["en", "auto"]);
export const outputLanguageSchema = z.enum(["en", "source"]);

export type LanguageMode = z.infer<typeof languageModeSchema>;
export type OutputLanguage = z.infer<typeof outputLanguageSchema>;

const LANGUAGE_LABELS: Record<string, string> = {
  en: "English",
  en_us: "English (US)",
  en_gb: "English (UK)",
  en_uk: "English (UK)",
  en_au: "English (AU)",
  es: "Spanish",
  fr: "French",
  de: "German",
  pt: "Portuguese",
  it: "Italian",
  nl: "Dutch",
  ja: "Japanese",
  ko: "Korean",
  zh: "Chinese",
  hi: "Hindi",
  ta: "Tamil",
  ar: "Arabic",
  pl: "Polish",
  tr: "Turkish",
  ru: "Russian",
  sv: "Swedish",
  vi: "Vietnamese",
  id: "Indonesian",
  da: "Danish",
  no: "Norwegian",
  fi: "Finnish",
  th: "Thai",
  uk: "Ukrainian",
};

export function languageLabel(code: string | null | undefined): string {
  if (!code) return "English";
  const normalized = code.trim().toLowerCase().replaceAll("-", "_");
  return (
    LANGUAGE_LABELS[normalized] ||
    LANGUAGE_LABELS[normalized.split("_")[0]] ||
    code.toUpperCase()
  );
}

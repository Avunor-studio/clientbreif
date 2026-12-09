import { z } from "zod";

export const brandingInputSchema = z.object({
  display_name: z.string().trim().max(120).default(""),
  logo_url: z
    .string()
    .trim()
    .max(500)
    .refine((value) => {
      if (value === "") return true;
      try {
        const url = new URL(value);
        if (url.protocol !== "https:") return false;
        if (url.username || url.password) return false;
        const host = url.hostname.toLowerCase();
        if (
          host === "localhost" ||
          host === "127.0.0.1" ||
          host === "[::1]" ||
          host.endsWith(".local") ||
          host.endsWith(".internal")
        ) {
          return false;
        }
        return true;
      } catch {
        return false;
      }
    }, "Logo URL must be a valid public https:// URL or empty.")
    .default(""),
  accent_color: z
    .string()
    .trim()
    .regex(/^#[0-9a-fA-F]{6}$/, "Choose a valid 6-digit hex color.")
    .default("#111111"),
  footer_note: z.string().trim().max(300).default(""),
});

export type WorkspaceBranding = z.infer<typeof brandingInputSchema>;

export function accentForeground(hex: string): "#ffffff" | "#111111" {
  const clean = /^#[0-9a-fA-F]{6}$/.test(hex) ? hex : "#111111";
  const r = parseInt(clean.slice(1, 3), 16) / 255;
  const g = parseInt(clean.slice(3, 5), 16) / 255;
  const b = parseInt(clean.slice(5, 7), 16) / 255;
  const toLinear = (c: number) =>
    c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  const luminance =
    0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
  return luminance > 0.36 ? "#111111" : "#ffffff";
}

export function hasCustomBranding(
  branding: WorkspaceBranding | null | undefined,
): boolean {
  if (!branding) return false;
  return Boolean(
    branding.display_name.trim() ||
      branding.logo_url.trim() ||
      branding.footer_note.trim() ||
      (branding.accent_color && branding.accent_color.toLowerCase() !== "#111111"),
  );
}

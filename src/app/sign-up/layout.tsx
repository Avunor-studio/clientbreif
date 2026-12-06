import type { Metadata } from "next";
import { privateMetadata } from "@/lib/seo";
import { ClerkShell } from "@/components/clerk-shell";
export const metadata: Metadata = privateMetadata;
export default function PrivateLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <ClerkShell>{children}</ClerkShell>;
}

import type { Metadata } from "next";
import { Geist, Newsreader } from "next/font/google";
import { getSiteConfig, privateMetadata, PRODUCTION_SITE_URL } from "@/lib/seo";
import "./globals.css";
import "./product.css";
import "./marketing.css";
const bodyFont = Geist({
  subsets: ["latin"],
  variable: "--font-body",
  display: "swap",
});
const editorialFont = Newsreader({
  subsets: ["latin"],
  style: ["normal", "italic"],
  variable: "--font-editorial",
  display: "swap",
});
export const metadata: Metadata = {
  metadataBase: new URL(getSiteConfig().origin || PRODUCTION_SITE_URL),
  title: {
    default: "ClientBrief — Your agency’s after-meeting workspace",
    template: "%s | ClientBrief",
  },
  description:
    "Turn client meeting recordings into project briefs, action items, and follow-up drafts.",
  ...privateMetadata,
};
export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="en"
      data-scroll-behavior="smooth"
      className={`${bodyFont.variable} ${editorialFont.variable}`}
    >
      <body>{children}</body>
    </html>
  );
}

import { ClerkProvider } from "@clerk/nextjs";
import { shadcn } from "@clerk/ui/themes";
import { PostHogIdentify } from "@/components/posthog-identify";

export function ClerkShell({ children }: { children: React.ReactNode }) {
  if (!process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY) {
    return <>{children}</>;
  }
  return (
    <ClerkProvider
      appearance={{
        theme: shadcn,
        variables: {
          colorPrimary: "#111111",
          colorPrimaryForeground: "#ffffff",
          colorBackground: "#ffffff",
          colorForeground: "#18181b",
          colorMuted: "#f1f1f3",
          colorMutedForeground: "#5d5d66",
          colorBorder: "#dedee3",
          colorInput: "#ffffff",
          colorInputForeground: "#18181b",
          colorRing: "#18181b55",
          colorSuccess: "#2d6349",
          colorDanger: "#a0382f",
          fontFamily: "var(--font-body), Arial, sans-serif",
          borderRadius: "0.25rem",
        },
      }}
      signInUrl="/sign-in"
      signUpUrl="/sign-up"
      signInForceRedirectUrl="/app"
      signUpForceRedirectUrl="/app"
    >
      <PostHogIdentify />
      {children}
    </ClerkProvider>
  );
}

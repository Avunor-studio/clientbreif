import "server-only";
import { createHash, createHmac } from "node:crypto";
import { isIP } from "node:net";
import { adminDb } from "./admin-db";
import { env } from "./config";

type Bucket = "api" | "processing" | "visitor";

export class ApiBudgetError extends Error {
  constructor(readonly status: 429 | 503, readonly retryAfter: number) {
    super(status === 429
      ? `Too many requests. Try again in ${retryAfter} seconds.`
      : "Request limits are temporarily unavailable. Try again shortly.");
  }
}

async function consume(subject: string, bucket: Bucket) {
  let wait: unknown;
  try {
    const result = await adminDb().rpc("consume_api_budget", { p_subject: subject, p_bucket: bucket });
    if (result.error) throw new Error("Budget unavailable");
    wait = result.data;
  } catch {
    throw new ApiBudgetError(503, 5);
  }
  if (typeof wait !== "number" || !Number.isSafeInteger(wait) || wait < 0)
    throw new ApiBudgetError(503, 5);
  if (wait > 0) throw new ApiBudgetError(429, wait);
}

export function startsProcessing(method: string, path: string[]) {
  return (
    method === "POST" &&
    path.length === 3 &&
    ((path[0] === "meetings" &&
      ["process", "generate", "generate-ephemeral"].includes(path[2])) ||
      (path[0] === "projects" &&
        ["prepare", "scope-check", "ask"].includes(path[2])))
  );
}

export async function limitAccount(userId: string, processing = false) {
  const subject = createHash("sha256").update(userId).digest("hex");
  await consume(subject, "api");
  if (processing) await consume(subject, "processing");
}

// The address header is trusted only when the platform or the operator states it.
// Vercel sets x-vercel-forwarded-for. Other hosts must name their proxy header in
// TRUSTED_PROXY_IP_HEADER, for example cf-connecting-ip behind Cloudflare.
function visitorAddress(headers: Headers): string | null {
  const source =
    process.env.VERCEL === "1"
      ? "x-vercel-forwarded-for"
      : process.env.TRUSTED_PROXY_IP_HEADER?.trim().toLowerCase();
  if (!source) return null;
  const value = headers.get(source)?.split(",")[0]?.trim();
  return value && isIP(value) ? value : null;
}

export async function limitVisitor(headers: Headers) {
  const address = visitorAddress(headers);
  // Without a trusted address, production refuses anonymous traffic instead of
  // putting every visitor in one bucket. Local development keeps one bucket.
  const identity =
    address ?? (process.env.NODE_ENV === "production" ? null : "local-shared");
  if (!identity) {
    console.warn("rate_limit.visitor_unconfigured", {
      hint: "Set TRUSTED_PROXY_IP_HEADER to the header your proxy uses for the client IP.",
    });
    throw new ApiBudgetError(503, 5);
  }
  const subject = createHmac("sha256", env("SUPABASE_SECRET_KEY")).update("visitor:" + identity).digest("hex");
  await consume(subject, "visitor");
}

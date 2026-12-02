import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import type { IssueState, Role } from "./types";

const sessionName = "mednexus_demo";
const globalSession = globalThis as typeof globalThis & { mednexusLocalSecret?: string };

function sign(value: string) {
  const secret = process.env.DEMO_SESSION_SECRET ||
    (!process.env.VERCEL ? (globalSession.mednexusLocalSecret ??= randomBytes(32).toString("hex")) : "");
  if (!secret) throw new Error("DEMO_SESSION_SECRET is required on Vercel");
  return createHmac("sha256", secret).update(value).digest("base64url");
}

function decode<T>(value?: string): T | null {
  if (!value) return null;
  const [payload, signature, extra] = value.split(".");
  if (!payload || !signature || extra) return null;
  const expected = sign(payload);
  if (signature.length !== expected.length || !timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) return null;
  try { return JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as T; } catch { return null; }
}

function encode(value: object) {
  const payload = Buffer.from(JSON.stringify(value)).toString("base64url");
  return `${payload}.${sign(payload)}`;
}

export function isRole(role: unknown): role is Role {
  return role === "clinician" || role === "coordinator";
}

export async function session() {
  const jar = await cookies();
  const active = decode<{ role: Role; expires: number }>(jar.get(sessionName)?.value);
  return active && isRole(active.role) && Date.now() < active.expires ? active.role : null;
}

export async function changeSession(role?: Role) {
  const jar = await cookies();
  if (!role) return jar.delete(sessionName);
  const seconds = 8 * 60 * 60;
  jar.set(sessionName, encode({ role, expires: Date.now() + seconds * 1000 }), options(seconds));
}

function options(maxAge: number) {
  return { httpOnly: true, sameSite: "lax" as const, secure: !!process.env.VERCEL, maxAge, path: "/" };
}

export async function issueState(patient: string, id: string, update?: IssueState): Promise<IssueState> {
  const jar = await cookies();
  const key = `mednexus_issue_${patient}_${id.replaceAll(".", "_")}`;
  if (update) {
    jar.set(key, encode(update), options(30 * 86400));
    return update;
  }
  return decode<IssueState>(jar.get(key)?.value) ?? { status: "open", events: [] };
}

export function sameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  try {
    const target = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
    return new URL(origin).host === target;
  } catch { return false; }
}

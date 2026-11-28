import "server-only";
import { createHash, timingSafeEqual } from "node:crypto";
import type { ZodType } from "zod";

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export function configured(name: string): string {
  const value = process.env[name];
  if (!value) throw new HttpError(503, `Missing server configuration: ${name}`);
  return value;
}

export function equalSecret(provided: string, expected: string): boolean {
  const digest = (value: string) => createHash("sha256").update(value).digest();
  return timingSafeEqual(digest(provided), digest(expected));
}

export function requireRole(request: Request, role: "agent" | "cfo") {
  const secret = request.headers.get("authorization") ?? "";
  const token = configured(role === "agent" ? "SPENDGUARD_AGENT_TOKEN" : "SPENDGUARD_CFO_TOKEN");
  if (!equalSecret(secret, `Bearer ${token}`)) throw new HttpError(401, "Unauthorized");
}

export async function parse<T>(request: Request, schema: ZodType<T>): Promise<T> {
  const body: unknown = await request.json().catch(() => {
    throw new HttpError(400, "Invalid JSON");
  });
  const parsed = schema.safeParse(body);
  if (!parsed.success) throw new HttpError(400, parsed.error.issues[0]?.message ?? "Invalid request");
  return parsed.data;
}

export async function route(handler: () => Promise<Response>, headers?: HeadersInit) {
  try {
    return await handler();
  } catch (error) {
    if (error instanceof HttpError) return Response.json({ error: error.message }, { status: error.status, headers });
    if (typeof error === "object" && error && "code" in error) {
      if (error.code === "23505") return Response.json({ error: "Record already exists" }, { status: 409, headers });
      if (error.code === "23503") return Response.json({ error: "Record is referenced or missing" }, { status: 409, headers });
      if (error.code === "42P01") {
        return Response.json(
          { error: "Database tables are missing. Run supabase/migrations/001, 002, and 003 in Supabase SQL Editor." },
          { status: 503, headers },
        );
      }
      if (error.code === "28P01") {
        return Response.json(
          { error: "Database password in DATABASE_URL was rejected by Supabase." },
          { status: 503, headers },
        );
      }
    }
    if (process.env.DATABASE_URL && !/^postgres(ql)?:\/\//i.test(process.env.DATABASE_URL)) {
      return Response.json(
        { error: "DATABASE_URL must be a postgresql:// connection string, not an https:// URL." },
        { status: 503, headers },
      );
    }
    console.error("[SpendGuard API]", error);
    return Response.json({ error: "The request could not be completed" }, { status: 500, headers });
  }
}

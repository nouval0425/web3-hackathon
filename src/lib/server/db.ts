import "server-only";
import postgres from "postgres";
import { configured } from "./http";

const globalForDb = globalThis as unknown as {
  __spendguardDb?: ReturnType<typeof postgres>;
  __spendguardDbUrl?: string;
};

export function db() {
  const url = configured("DATABASE_URL");
  if (!globalForDb.__spendguardDb || globalForDb.__spendguardDbUrl !== url) {
    const useSsl = /supabase\.(co|com)/i.test(url);
    globalForDb.__spendguardDb = postgres(url, {
      prepare: false,
      ssl: useSsl ? "require" : undefined,
      max: 5,
      idle_timeout: 20,
      connect_timeout: 15,
      transform: { undefined: null },
    });
    globalForDb.__spendguardDbUrl = url;
  }
  return globalForDb.__spendguardDb;
}

export type DatabaseTime = Date | string;

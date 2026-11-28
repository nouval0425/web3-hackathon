import "server-only";
import postgres from "postgres";
import { configured } from "./http";

let database: ReturnType<typeof postgres> | undefined;

export function db() {
  database ??= postgres(configured("DATABASE_URL"), {
    prepare: false,
    max: 5,
    idle_timeout: 20,
    connect_timeout: 5,
    transform: { undefined: null },
  });
  return database;
}

export type DatabaseTime = Date | string;

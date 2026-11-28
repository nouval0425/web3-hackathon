import { z } from "zod";
import { parse, requireRole, route } from "@/lib/server/http";
import { freezeAgent } from "@/lib/server/spending";

const payload = z.object({
  agent_id: z.string().min(1).max(32),
  reason: z.string().min(1).max(128).refine((value) => Buffer.byteLength(value) <= 128),
});

export async function POST(request: Request) {
  return route(async () => {
    requireRole(request, "cfo");
    const body = await parse(request, payload);
    const result = await freezeAgent(body.agent_id, body.reason);
    return Response.json(result, { status: result.freeze_confirmed ? 200 : 202 });
  });
}

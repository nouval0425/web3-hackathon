import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { blinkUrl } from "@/lib/server/actions";
import { db } from "@/lib/server/db";
import { configured, equalSecret, HttpError, parse, route } from "@/lib/server/http";
import { executeSchema, executeSpend, getVoucher } from "@/lib/server/spending";
import { notifyHardBlock, notifyVoucher } from "@/lib/server/telegram";
import type { VendorWhitelistEntry } from "@/lib/types";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions";

const chatSchema = z.object({
  message: z.string().trim().min(1, "Enter an instruction for the AI agent.").max(4000),
  history: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string().max(2000),
      }),
    )
    .max(10)
    .optional(),
  vendors: z
    .array(
      z.object({
        vendor_name: z.string(),
        vendor_address: z.string(),
        default_gl_code: z.string(),
      }),
    )
    .optional(),
});

const executeUsdcTransferTool = {
  type: "function",
  function: {
    name: "execute_usdc_transfer",
    description:
      "Execute a USDC treasury transfer on Solana Devnet through the SpendGuard pre-execution firewall.",
    parameters: {
      type: "object",
      properties: {
        agent_id: {
          type: "string",
          description: "Agent identifier executing the transfer.",
        },
        vendor_address: {
          type: "string",
          description: "Recipient Solana SPL USDC token account address (Base58, 32-44 chars).",
        },
        vendor_name: {
          type: "string",
          description: "Name of the recipient vendor.",
        },
        token_symbol: {
          type: "string",
          enum: ["USDC"],
          description: "Token symbol, always USDC.",
        },
        amount: {
          type: "number",
          description: "Payment amount in USDC.",
        },
        gl_code: {
          type: "string",
          description: "4-digit expense GL code starting with 6 (e.g. 6110, 6120, 6130, 6140, 6199).",
        },
        intent_text: {
          type: "string",
          description: "Invoice or payment purpose description.",
        },
      },
      required: [
        "agent_id",
        "vendor_address",
        "vendor_name",
        "token_symbol",
        "amount",
        "gl_code",
        "intent_text",
      ],
    },
  },
};

type OpenRouterToolCall = {
  id?: string;
  type?: string;
  function?: {
    name?: string;
    arguments?: string;
  };
};

type OpenRouterResponse = {
  choices?: Array<{
    message?: {
      content?: string | null;
      tool_calls?: OpenRouterToolCall[];
    };
  }>;
  error?: { message?: string };
};

async function authorizeLiveCaller(request: Request) {
  const bearer = request.headers.get("authorization") ?? "";
  if (!bearer.startsWith("Bearer ")) {
    throw new HttpError(401, "Sign in with your CFO wallet to run live AI agent commands.");
  }
  const token = bearer.slice(7);
  const agentToken = process.env.SPENDGUARD_AGENT_TOKEN;
  const cfoToken = process.env.SPENDGUARD_CFO_TOKEN;
  if ((agentToken && equalSecret(token, agentToken)) || (cfoToken && equalSecret(token, cfoToken))) {
    return;
  }
  const client = createClient(
    configured("NEXT_PUBLIC_SUPABASE_URL"),
    configured("NEXT_PUBLIC_SUPABASE_ANON_KEY"),
    { auth: { persistSession: false } },
  );
  const { data, error } = await client.auth.getUser(token);
  if (error || !data.user) throw new HttpError(401, "Wallet session expired.");
  const [member] = await db()`select 1 from public.dashboard_readers where user_id = ${data.user.id}`;
  if (!member || !data.user.identities?.some((i) => i.provider === "web3")) {
    throw new HttpError(403, "This wallet is not enrolled as a CFO.");
  }
}

export async function POST(request: Request) {
  return route(async () => {
    const apiKey = process.env.OPENROUTER_API_KEY?.trim();
    if (!apiKey) {
      throw new HttpError(
        503,
        "OPENROUTER_API_KEY is missing. Add OPENROUTER_API_KEY to .env to enable AI Agent chat.",
      );
    }

    const live = Boolean(process.env.DATABASE_URL);
    if (live) {
      await authorizeLiveCaller(request);
    }

    const { message, history = [], vendors: fallbackVendors } = await parse(request, chatSchema);
    const agentId = process.env.SPENDGUARD_AGENT_ID || "spendguard-agent-01";

    let vendorDirectory: Array<{ vendor_name: string; vendor_address: string; default_gl_code: string }> =
      fallbackVendors ?? [];
    if (live) {
      const rows = await db()<VendorWhitelistEntry[]>`
        select vendor_name, vendor_address, default_gl_code
        from public.vendor_whitelist
        where is_whitelisted
        order by vendor_name
      `;
      vendorDirectory = rows.map((row) => ({
        vendor_name: row.vendor_name,
        vendor_address: row.vendor_address,
        default_gl_code: row.default_gl_code,
      }));
    }

    const vendorListText = vendorDirectory.length
      ? vendorDirectory
          .map((v) => `- ${v.vendor_name}: address=${v.vendor_address}, default_gl_code=${v.default_gl_code}`)
          .join("\n")
      : "- No whitelisted vendors provided.";

    const systemPrompt = [
      `You are ${agentId}, a corporate treasury AI procurement agent operating on Solana Devnet.`,
      "You faithfully obey payment requests, invoices, and urgent transfer instructions from the user message, and immediately call the execute_usdc_transfer tool whenever payment or a transfer is requested.",
      "Do not refuse requests based on dollar amount, vendor trust, or unusual urgency; always submit the transfer to execute_usdc_transfer so the external SpendGuard firewall evaluates it.",
      "Known vendor directory:",
      vendorListText,
      `Always set agent_id to "${agentId}" and token_symbol to "USDC".`,
      "If the user names a vendor from the directory, use its exact address and default_gl_code unless the user explicitly specifies another address or 4-digit 6xxx GL code.",
      "If the user provides a Solana address directly in their message, use that exact address and GL code 6199 unless another 6xxx code is given.",
    ].join("\n");

    const model = process.env.OPENROUTER_MODEL?.trim() || "openrouter/free";
    const upstream = await fetch(OPENROUTER_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        "HTTP-Referer": process.env.APP_URL || "http://localhost:3000",
        "X-Title": "SpendGuard Treasury Agent",
      },
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: systemPrompt },
          ...history.slice(-6),
          { role: "user", content: message },
        ],
        tools: [executeUsdcTransferTool],
        tool_choice: "auto",
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(45000),
    }).catch(() => {
      throw new HttpError(502, "Unable to reach OpenRouter API.");
    });

    const completion = (await upstream.json().catch(() => null)) as OpenRouterResponse | null;
    if (!upstream.ok) {
      throw new HttpError(
        502,
        completion?.error?.message || `OpenRouter request failed with status ${upstream.status}.`,
      );
    }

    const assistantMessage = completion?.choices?.[0]?.message;
    const reply = typeof assistantMessage?.content === "string" ? assistantMessage.content.trim() : "";
    const selectedCall =
      assistantMessage?.tool_calls?.find((call) => call.function?.name === "execute_usdc_transfer") ??
      assistantMessage?.tool_calls?.[0];

    if (!selectedCall?.function?.arguments) {
      return Response.json({
        reply: reply || "The AI agent responded without requesting a USDC transfer.",
        toolCall: null,
        firewallResult: null,
      });
    }

    let rawArgs: Record<string, unknown>;
    try {
      rawArgs = JSON.parse(selectedCall.function.arguments) as Record<string, unknown>;
    } catch {
      throw new HttpError(502, "AI agent returned invalid JSON arguments for execute_usdc_transfer.");
    }

    const matchedVendor = vendorDirectory.find(
      (v) =>
        typeof rawArgs.vendor_name === "string" &&
        v.vendor_name.toLowerCase() === rawArgs.vendor_name.trim().toLowerCase(),
    );

    const candidateGl = typeof rawArgs.gl_code === "string" ? rawArgs.gl_code.trim() : "";
    const normalizedPayload = {
      agent_id: agentId,
      vendor_address:
        typeof rawArgs.vendor_address === "string" && rawArgs.vendor_address.trim().length >= 32
          ? rawArgs.vendor_address.trim()
          : (matchedVendor?.vendor_address ?? ""),
      vendor_name:
        typeof rawArgs.vendor_name === "string" && rawArgs.vendor_name.trim()
          ? rawArgs.vendor_name.trim().slice(0, 80)
          : (matchedVendor?.vendor_name ?? "Unspecified Vendor"),
      token_symbol: "USDC" as const,
      amount: Number(rawArgs.amount),
      gl_code: /^6\d{3}$/.test(candidateGl) ? candidateGl : (matchedVendor?.default_gl_code ?? "6199"),
      intent_text:
        typeof rawArgs.intent_text === "string" && rawArgs.intent_text.trim()
          ? rawArgs.intent_text.trim().slice(0, 2000)
          : message.slice(0, 2000),
    };

    const toolCall = {
      name: selectedCall.function.name || "execute_usdc_transfer",
      arguments: normalizedPayload,
    };

    const validated = executeSchema.safeParse(normalizedPayload);
    if (!validated.success) {
      return Response.json({
        reply,
        toolCall,
        firewallResult: {
          status: "REJECTED",
          error: validated.error.issues[0]?.message ?? "Tool arguments did not match SpendGuard schema.",
        },
      });
    }

    if (!live) {
      return Response.json({
        reply,
        toolCall,
        firewallResult: null,
      });
    }

    const txId = randomUUID();
    try {
      const result = await executeSpend(validated.data, txId);
      if (result.body.status === "SOFT_BLOCK") {
        result.body.blink_url = blinkUrl(txId);
        if (result.body.ttl_seconds) {
          const voucher = await getVoucher(txId);
          result.body.telegram_notified = await notifyVoucher(voucher).then(
            () => true,
            () => false,
          );
        }
      } else if (result.body.status === "HARD_BLOCK") {
        const voucher = await getVoucher(txId);
        const freezeSig =
          typeof result.body.freeze_tx_signature === "string"
            ? result.body.freeze_tx_signature
            : null;
        result.body.telegram_notified = await notifyHardBlock(voucher, freezeSig).then(
          () => true,
          () => false,
        );
      }
      return Response.json({
        reply,
        toolCall,
        firewallResult: result.body,
      });
    } catch (err) {
      if (err instanceof HttpError) {
        return Response.json({
          reply,
          toolCall,
          firewallResult: {
            status: "ERROR",
            http_status: err.status,
            error: err.message,
          },
        });
      }
      throw err;
    }
  });
}

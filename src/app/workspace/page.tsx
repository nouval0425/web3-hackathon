import type { Metadata } from "next";
import { Workspace } from "@/components/Workspace";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "SpendGuard | Treasury Workspace",
  description:
    "Interactive AI agent simulator, 2-layer pre-execution firewall feed, CFO soft-block approvals, and double-entry general ledger on Solana Devnet.",
};

export default function WorkspacePage() {
  return <Workspace live={Boolean(process.env.DATABASE_URL)} />;
}

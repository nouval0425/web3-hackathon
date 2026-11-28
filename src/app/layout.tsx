import "./globals.css";
import type { ReactNode } from "react";
export const metadata = { title: "SpendGuard | Treasury workspace", description: "Inspect agent spending, approve vouchers and review the treasury ledger." };
export default function Layout({ children }: { children: ReactNode }) {
  return <html lang="en"><body>{children}</body></html>;
}

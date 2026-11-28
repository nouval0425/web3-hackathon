import { Workspace } from "@/components/Workspace";
export const dynamic = "force-dynamic";
export default function Page() {
  return <Workspace live={Boolean(process.env.DATABASE_URL)} />;
}

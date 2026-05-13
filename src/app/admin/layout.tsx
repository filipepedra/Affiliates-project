import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/admin/utils";

interface AdminLayoutProps {
  children: React.ReactNode;
}

export default async function AdminLayout({ children }: AdminLayoutProps) {
  const adminResult = await requireAdmin();

  if ("error" in adminResult) {
    redirect("/");
  }

  return <>{children}</>;
}

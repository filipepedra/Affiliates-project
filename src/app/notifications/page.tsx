"use client";

import { useRouter } from "next/navigation";
import { Layout } from "@/components/layout";
import { TitleHeader } from "@/components/title-header";
import { withAuth } from "@/hoc/withAuth";
import { WhatsAppNotificationSettings } from "@/components/whatsapp-notification-settings";

function NotificationsPage() {
  const router = useRouter();

  return (
    <Layout>
      <div className="flex items-center justify-between pb-9">
        <TitleHeader
          titleText="Notificações"
          backButtonFunction={() => router.push("/")}
        />
      </div>

      <WhatsAppNotificationSettings />
    </Layout>
  );
}

export default withAuth(NotificationsPage);

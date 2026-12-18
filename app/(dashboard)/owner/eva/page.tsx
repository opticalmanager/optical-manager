import { redirect } from "next/navigation";
import { eq, asc } from "drizzle-orm";
import { db } from "@/lib/drizzle";
import { organizations, shops } from "@/db/schema";
import { getCurrentUser } from "@/services/auth.service";
import { listEvaConversations } from "@/eva/repositories/evaStorage";
import { EvaWorkspace } from "@/components/eva/EvaWorkspace";
import type {
  EvaConversationItem,
  EvaShopOption,
} from "@/components/eva/types";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Eva AI Copilot | Owner Dashboard | Optical Manager",
};

export default async function OwnerEvaPage() {
  const user = await getCurrentUser();

  if (!user) {
    redirect("/login");
  }

  if (user.role !== "OWNER" || !user.organizationId) {
    if (user.role === "SHOP_MANAGER") {
      redirect("/shop/dashboard");
    }
    redirect("/login");
  }

  const [orgRows, shopRows, initialConversations] = await Promise.all([
    db
      .select({ name: organizations.name })
      .from(organizations)
      .where(eq(organizations.id, user.organizationId))
      .limit(1),
    db
      .select({
        id: shops.id,
        name: shops.name,
        address: shops.address,
        settings: shops.settings,
      })
      .from(shops)
      .where(eq(shops.organizationId, user.organizationId))
      .orderBy(asc(shops.name)),
    listEvaConversations({
      organizationId: user.organizationId,
      ownerUserId: user.id,
      limit: 50,
    }).catch(() => []),
  ]);

  const shopOptions: EvaShopOption[] = shopRows.map((s) => {
    const nickname =
      s.settings && typeof s.settings === "object" && "nickname" in s.settings
        ? String((s.settings as { nickname?: string }).nickname || "").trim() || null
        : null;
    return {
      id: s.id,
      name: s.name,
      nickname,
      city: s.address || null,
    };
  });

  const serializedConversations: EvaConversationItem[] = initialConversations.map(
    (c) => ({
      id: c.id,
      title: c.title,
      shopScopeId: c.shopScopeId ?? null,
      isArchived: c.isArchived,
      createdAt: c.createdAt.toISOString(),
      updatedAt: c.updatedAt.toISOString(),
    })
  );

  return (
    <div className="-m-6 sm:-m-8 h-[calc(100dvh-4rem)] w-[calc(100%+3rem)] sm:w-[calc(100%+4rem)] overflow-hidden bg-white">
      <EvaWorkspace
        ownerName={user.fullName || "Owner"}
        organizationName={orgRows[0]?.name || "Optical Organization"}
        shops={shopOptions}
        initialConversations={serializedConversations}
      />
    </div>
  );
}

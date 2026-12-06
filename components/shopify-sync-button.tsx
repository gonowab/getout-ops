"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui";
import { useToast } from "@/components/toast";
import { syncShopifyOrder } from "@/lib/actions/shopify";

export function ShopifySyncButton({ orderId }: { orderId: string }) {
  const router = useRouter();
  const { toast } = useToast();
  const [pending, start] = useTransition();
  const [lastSynced, setLastSynced] = useState<Date | null>(null);

  function sync() {
    start(async () => {
      const result = await syncShopifyOrder(orderId);
      if (!result.ok) {
        toast({ kind: "error", text: result.error });
        return;
      }
      setLastSynced(new Date());
      toast({ kind: "ok", text: result.message ?? "Ordern synkades från Shopify" });
      router.refresh();
    });
  }

  return (
    <Button size="sm" disabled={pending} onClick={sync} title={lastSynced ? `Synkad ${lastSynced.toLocaleTimeString("sv-SE")}` : undefined}>
      <RefreshCw className={`size-3.5 ${pending ? "animate-spin" : ""}`} />
      {pending ? "Synkar…" : "Synka från Shopify"}
    </Button>
  );
}

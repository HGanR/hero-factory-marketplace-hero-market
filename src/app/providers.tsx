"use client";

import { wagmiConfig } from "@/config/wagmi";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState } from "react";
import { usePathname } from "next/navigation";
import { WagmiProvider } from "wagmi";
import { MarketplaceSessionAnalytics } from "@/components/analytics/MarketplaceSessionAnalytics";

export default function Providers({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(() => new QueryClient());
  const pathname = usePathname();

  const sensitiveConfirmationRoute =
    pathname === "/skipper/verify-email" ||
    pathname?.startsWith("/skipper/verify-email/");

  return (
    <WagmiProvider config={wagmiConfig}>
      <QueryClientProvider client={queryClient}>
        {!sensitiveConfirmationRoute && (
          <MarketplaceSessionAnalytics />
        )}
        {children}
      </QueryClientProvider>
    </WagmiProvider>
  );
}



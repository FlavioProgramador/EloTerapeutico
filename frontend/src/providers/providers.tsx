"use client";

import { QueryClientProvider } from "@tanstack/react-query";
import { ReactQueryDevtools } from "@tanstack/react-query-devtools";
import { Toaster } from "sonner";

import { ConfirmProvider } from "@/components/ui/confirm-dialog";
import { AuthProvider } from "@/contexts/auth";
import { OrganizationProvider } from "@/contexts/organization";
import { ThemeProvider } from "./theme-provider";
import { queryClient } from "./query-client";

export function Providers({
  children,
  nonce,
}: {
  children: React.ReactNode;
  /** Nonce do CSP para o script inline do next-themes. */
  nonce?: string;
}) {
  return (
    <ThemeProvider nonce={nonce}>
      <QueryClientProvider client={queryClient}>
        <ConfirmProvider>
          <AuthProvider>
            <OrganizationProvider>{children}</OrganizationProvider>
          </AuthProvider>
        </ConfirmProvider>
        <Toaster
          position="bottom-center"
          closeButton
          theme="system"
          toastOptions={{
            classNames: {
              toast:
                "bg-popover text-popover-foreground border border-border shadow-xl shadow-black/10",
              title: "font-semibold text-sm",
              description: "text-muted-foreground text-sm",
              closeButton: "!bg-popover !border-border !text-muted-foreground hover:!text-foreground",
              success: "border-l-4 border-l-success",
              error: "border-l-4 border-l-destructive",
              warning: "border-l-4 border-l-warning",
              info: "border-l-4 border-l-info",
            },
            duration: 4000,
          }}
        />
        {process.env.NODE_ENV === "development" && (
          // O canto direito é da Lia; o esquerdo, do indicador do Next.
          <div className="fixed bottom-3 left-[17rem] z-10">
            <ReactQueryDevtools initialIsOpen={false} buttonPosition="relative" />
          </div>
        )}
      </QueryClientProvider>
    </ThemeProvider>
  );
}

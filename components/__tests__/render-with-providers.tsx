import type { ReactElement, ReactNode } from "react";
import { render } from "@testing-library/react";
import { SWRConfig } from "swr";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { fetcher } from "@/lib/fetcher";
import { TooltipProvider } from "@/components/ui/tooltip";

type AppRouter = NonNullable<React.ContextType<typeof AppRouterContext>>;

const noop = () => {};

const testRouter = {
  back: noop,
  forward: noop,
  refresh: noop,
  hmrRefresh: noop,
  push: noop,
  replace: noop,
  prefetch: noop,
} as unknown as AppRouter;

/**
 * Renders `ui` inside a fresh SWR cache (so tests never share data), an app
 * router context (so `useRouter()` works outside Next.js) and the tooltip
 * provider the root layout supplies.
 */
export function renderWithProviders(ui: ReactElement) {
  function Providers({ children }: { children: ReactNode }) {
    return (
      <AppRouterContext.Provider value={testRouter}>
        <SWRConfig
          value={{
            provider: () => new Map(),
            fetcher,
            dedupingInterval: 0,
            revalidateOnFocus: false,
          }}
        >
          <TooltipProvider>{children}</TooltipProvider>
        </SWRConfig>
      </AppRouterContext.Provider>
    );
  }
  return render(ui, { wrapper: Providers });
}

/** A JSON response for a mocked `fetch`. */
export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

/** The URL of a `fetch` call, whatever form its input took. */
export function requestUrl(input: RequestInfo | URL): URL {
  const raw =
    typeof input === "string"
      ? input
      : input instanceof URL
        ? input.href
        : input.url;
  return new URL(raw, "http://localhost");
}

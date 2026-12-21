import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { expect, it, vi } from "vitest";
import { UserFacingError } from "../../../errors";
import { WorkspaceDashboardRoute } from "./WorkspaceRoutes";

vi.mock("../../../stores/auth.store", () => ({
  useAuthStore: (select: (state: unknown) => unknown) =>
    select({
      session: { scope: "workspace:team", user: { id: "user" }, accessToken: "token" }
    })
}));

it("replaces the workspace with a maintenance notice even with cached access", async () => {
  const client = new QueryClient();
  const queryKey = ["workspace-membership", "team", "user", "token"];
  client.setQueryData(queryKey, { canAccess: true });
  await client.prefetchQuery({
    queryKey,
    queryFn: async () => {
      throw new UserFacingError("internal detail", "workspace_maintenance");
    },
    retry: false
  });
  const html = renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={["/team"]}>
        <Routes>
          <Route path="/:workspaceSlug" element={<WorkspaceDashboardRoute />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
  expect(html).toContain("This site is under maintenance");
  expect(html).toContain("contact your administrator");
  expect(html).toContain("Sign out");
  expect(html).not.toContain("internal detail");
  client.clear();
});

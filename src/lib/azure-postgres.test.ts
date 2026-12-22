import { afterEach, expect, it, vi } from "vitest";

import { azureDatabaseUrl, postgresOptions, postgresToken } from "./azure-postgres";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

function useIdentity() {
  vi.stubEnv("DOSSIER_AZURE_POSTGRES", "true");
  vi.stubEnv("PGHOST", "example.postgres.database.azure.com");
  vi.stubEnv("PGDATABASE", "dossier");
  vi.stubEnv("PGUSER", "dossier-app");
  vi.stubEnv("AZURE_CLIENT_ID", "test-client");
  vi.stubEnv("IDENTITY_ENDPOINT", "http://localhost/identity");
  vi.stubEnv("IDENTITY_HEADER", "test-header");
}

it("leaves the connection string alone outside Azure", () => {
  vi.stubEnv("DOSSIER_AZURE_POSTGRES", undefined);
  const connectionString = "postgresql://localhost/dossier";
  expect(postgresOptions(connectionString)).toEqual({ connectionString });
});

it("uses TLS and requests a token for each new connection, not just at startup", async () => {
  useIdentity();
  const request = vi.fn()
    .mockResolvedValueOnce(Response.json({ access_token: "first" }))
    .mockResolvedValueOnce(Response.json({ access_token: "second" }));
  vi.stubGlobal("fetch", request);
  const url = azureDatabaseUrl();
  expect(url.password).toBe("");
  const options = postgresOptions(url.href);
  expect(options.ssl).toEqual({ rejectUnauthorized: true });
  if (!options.password) throw new Error("Expected managed identity authentication");
  expect(await options.password()).toBe("first");
  expect(await options.password()).toBe("second");
  const endpoint = new URL(request.mock.calls[0][0]);
  expect(endpoint.searchParams.get("client_id")).toBe("test-client");
  expect(endpoint.searchParams.get("resource")).toBe("https://ossrdbms-aad.database.windows.net");
});

it("rejects an unexpected database host and does not echo identity errors", async () => {
  useIdentity();
  vi.stubEnv("PGHOST", "example.postgres.database.azure.com.invalid");
  expect(() => azureDatabaseUrl()).toThrow(/PGHOST/);
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("private error", { status: 403 })));
  await expect(postgresToken()).rejects.toThrow(/^PostgreSQL managed identity request failed \(HTTP 403\)\.$/);
});

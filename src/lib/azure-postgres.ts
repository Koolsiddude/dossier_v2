// The Container Apps identity endpoint handles caching. pg calls this function
// for each new connection, including connections opened long after startup.
export async function postgresToken(): Promise<string> {
  const { IDENTITY_ENDPOINT, IDENTITY_HEADER, AZURE_CLIENT_ID } = process.env;
  if (!IDENTITY_ENDPOINT || !IDENTITY_HEADER || !AZURE_CLIENT_ID) {
    throw new Error("Azure PostgreSQL requires the Container Apps managed identity and AZURE_CLIENT_ID.");
  }
  const endpoint = new URL(IDENTITY_ENDPOINT);
  endpoint.searchParams.set("api-version", "2019-08-01");
  endpoint.searchParams.set("resource", "https://ossrdbms-aad.database.windows.net");
  endpoint.searchParams.set("client_id", AZURE_CLIENT_ID);
  const response = await fetch(endpoint, {
    headers: { "X-IDENTITY-HEADER": IDENTITY_HEADER },
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`PostgreSQL managed identity request failed (HTTP ${response.status}).`);
  const body: unknown = await response.json();
  if (!body || typeof body !== "object" || !("access_token" in body) ||
      typeof body.access_token !== "string" || !body.access_token) {
    throw new Error("Managed identity returned no PostgreSQL access token.");
  }
  return body.access_token;
}

export function azureDatabaseUrl(): URL {
  const { PGHOST, PGDATABASE, PGUSER } = process.env;
  if (!PGHOST || !/^[a-z0-9-]+\.postgres\.database\.azure\.com$/i.test(PGHOST) || !PGDATABASE || !PGUSER) {
    throw new Error("Azure PostgreSQL requires PGHOST, PGDATABASE and PGUSER.");
  }
  const url = new URL(`postgresql://${PGHOST}:5432/${encodeURIComponent(PGDATABASE)}?sslmode=require`);
  url.username = PGUSER;
  return url;
}

export function postgresOptions(connectionString: string) {
  if (process.env.DOSSIER_AZURE_POSTGRES !== "true") return { connectionString };
  const url = azureDatabaseUrl();
  return {
    host: url.hostname,
    database: decodeURIComponent(url.pathname.slice(1)),
    user: decodeURIComponent(url.username),
    port: 5432,
    ssl: { rejectUnauthorized: true },
    password: postgresToken,
  };
}

function required(env: Readonly<Record<string, string | undefined>>, key: string) {
  const value = env[key]?.trim();
  if (!value) throw Error("Hosted Archie settings are incomplete.");
  return value;
}
const loopback = (url: URL) => ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
const noUserInfo = (url: URL) => !url.username && !url.password;
export function hostedSettings(env: Readonly<Record<string, string | undefined>> = process.env) {
  const localTest = env.ARCHIE_LOOPBACK_IDENTITY_TEST === "1";
  const app = new URL(required(env, "ARCHIE_PUBLIC_ORIGIN"));
  const issuer = new URL(required(env, "ARCHIE_OIDC_ISSUER"));
  const recovery = new URL(required(env, "ARCHIE_OIDC_RECOVERY_URL"));
  const database = new URL(required(env, "ARCHIE_DATABASE_URL"));
  const browserUrl = (url: URL) =>
    noUserInfo(url) &&
    !url.hash &&
    (localTest
      ? loopback(url) && ["http:", "https:"].includes(url.protocol)
      : url.protocol === "https:");
  if (
    !browserUrl(app) ||
    !browserUrl(issuer) ||
    !browserUrl(recovery) ||
    app.pathname !== "/" ||
    app.search ||
    issuer.search ||
    recovery.origin !== issuer.origin ||
    !["postgres:", "postgresql:"].includes(database.protocol) ||
    !database.hostname ||
    !database.username ||
    !database.pathname.slice(1) ||
    database.search ||
    database.hash ||
    (localTest && !loopback(database))
  )
    throw Error("Hosted Archie settings are invalid.");
  return {
    appOrigin: app.origin,
    issuer,
    recoveryUrl: recovery.href,
    clientId: required(env, "ARCHIE_OIDC_CLIENT_ID"),
    clientSecret: required(env, "ARCHIE_OIDC_CLIENT_SECRET"),
    localTest,
    db: {
      host: database.hostname.replace(/^\[|\]$/g, ""),
      port: database.port ? Number(database.port) : 5432,
      database: decodeURIComponent(database.pathname.slice(1)),
      user: decodeURIComponent(database.username),
      password: decodeURIComponent(database.password),
      ssl: localTest
        ? (false as const)
        : {
            rejectUnauthorized: true,
            ...(env.ARCHIE_DATABASE_CA ? { ca: env.ARCHIE_DATABASE_CA } : {}),
          },
    },
  };
}
export type HostedSettings = ReturnType<typeof hostedSettings>;

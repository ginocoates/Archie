import assert from "node:assert/strict";
import test from "node:test";
import { hostedSettings } from "../src/hosted/config";

const live = {
  ARCHIE_PUBLIC_ORIGIN: "https://archie.example.test",
  ARCHIE_OIDC_ISSUER: "https://id.example.test",
  ARCHIE_OIDC_RECOVERY_URL: "https://id.example.test/recover",
  ARCHIE_OIDC_CLIENT_ID: "test-client",
  ARCHIE_OIDC_CLIENT_SECRET: "fixture-only",
  ARCHIE_DATABASE_URL: "postgresql://archie_runtime:fixture@db.example.test/archie",
};

test("real hosted configuration cannot disable certificate verification through the connection URL", () => {
  assert.deepEqual(hostedSettings(live).db.ssl, { rejectUnauthorized: true });
  assert.throws(
    () =>
      hostedSettings({
        ...live,
        ARCHIE_DATABASE_URL: live.ARCHIE_DATABASE_URL + "?sslmode=disable",
      }),
    /invalid/,
  );
  assert.throws(
    () =>
      hostedSettings({
        ...live,
        ARCHIE_PUBLIC_ORIGIN: "http://archie.example.test",
      }),
    /invalid/,
  );
  assert.throws(
    () =>
      hostedSettings({
        ...live,
        ARCHIE_OIDC_RECOVERY_URL: "https://different.example.test/recover",
      }),
    /invalid/,
  );
});
test("non-TLS tests permit only loopback application, issuer, recovery and database", () => {
  const local = {
    ...live,
    ARCHIE_LOOPBACK_IDENTITY_TEST: "1",
    ARCHIE_PUBLIC_ORIGIN: "http://127.0.0.1:1234",
    ARCHIE_OIDC_ISSUER: "http://127.0.0.1:1235",
    ARCHIE_OIDC_RECOVERY_URL: "http://127.0.0.1:1235/recover",
    ARCHIE_DATABASE_URL: "postgresql://archie_runtime:fixture@127.0.0.1:1236/archie",
  };
  assert.equal(hostedSettings(local).db.ssl, false);
  assert.throws(() => hostedSettings({ ...live, ARCHIE_LOOPBACK_IDENTITY_TEST: "1" }), /invalid/);
  assert.throws(
    () => hostedSettings({ ...local, ARCHIE_DATABASE_URL: live.ARCHIE_DATABASE_URL }),
    /invalid/,
  );
});

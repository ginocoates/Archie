import * as client from "openid-client";
import type { HostedSettings } from "./config";

let pending: Promise<client.Configuration> | undefined;
function configuration(settings: HostedSettings) {
  if (pending) return pending;
  pending = client
    .discovery(
      settings.issuer,
      settings.clientId,
      settings.clientSecret,
      client.ClientSecretBasic(settings.clientSecret),
      {
        execute: [
          ...(settings.localTest ? [client.allowInsecureRequests] : []),
          client.enableNonRepudiationChecks,
        ],
      },
    )
    .then((config) => {
      if (settings.localTest) {
        const metadata = config.serverMetadata();
        for (const endpoint of [
          metadata.authorization_endpoint,
          metadata.token_endpoint,
          metadata.jwks_uri,
        ]) {
          if (!endpoint || new URL(endpoint).origin !== settings.issuer.origin)
            throw Error("Test identity endpoints must stay on the loopback issuer.");
        }
      }
      return config;
    })
    .catch((cause: unknown) => {
      pending = undefined;
      throw cause;
    });
  return pending;
}

export async function beginAuthorization(
  settings: HostedSettings,
  redirectUri: string,
  create: boolean,
) {
  const config = await configuration(settings);
  const supportedPrompts = config.serverMetadata().prompt_values_supported;
  if (create && (!Array.isArray(supportedPrompts) || !supportedPrompts.includes("create")))
    throw Error("The identity provider must enable self-service registration.");
  const state = client.randomState();
  const nonce = client.randomNonce();
  const verifier = client.randomPKCECodeVerifier();
  const location = client.buildAuthorizationUrl(config, {
    redirect_uri: redirectUri,
    scope: "openid",
    state,
    nonce,
    code_challenge: await client.calculatePKCECodeChallenge(verifier),
    code_challenge_method: "S256",
    ...(create ? { prompt: "create" } : {}),
  });
  return { location, state, nonce, verifier };
}

export async function exchangeAuthorization(
  settings: HostedSettings,
  callback: URL,
  flow: { state: string; nonce: string; verifier: string },
) {
  const config = await configuration(settings);
  const tokens = await client.authorizationCodeGrant(config, callback, {
    expectedState: flow.state,
    expectedNonce: flow.nonce,
    pkceCodeVerifier: flow.verifier,
    idTokenExpected: true,
  });
  const claims = tokens.claims();
  const providerIssuer = config.serverMetadata().issuer;
  if (!claims || claims.iss !== providerIssuer || !claims.sub || claims.sub.length > 255)
    throw Error("The identity provider did not return a usable identity.");
  return { issuer: claims.iss, subject: claims.sub };
}

import HostedViewerGate from "../src/hosted/recovery/HostedViewerGate";
import HostedSignOut from "../src/hosted/recovery/HostedSignOut";
import LocalDrafts from "../src/hosted/recovery/LocalDrafts";
import { cookies } from "next/headers";
import LocalEditor from "../src/LocalEditor";
import HostedCreate from "../src/hosted/HostedCreate";
import HostedImport from "../src/hosted/HostedImport";
import HostedDelete from "../src/hosted/HostedDelete";
import { privateLibrary } from "../src/hosted/accounts";
import { cookieName } from "../src/hosted/actions";
import { hostedSettings } from "../src/hosted/config";
import "./hosted.css";

export const dynamic = "force-dynamic";
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ account?: string | string[] }>;
}) {
  const mode = process.env.ARCHIE_WEB_MODE ?? "local";
  if (mode === "local") return <LocalEditor />;
  try {
    if (mode !== "hosted") throw Error("Unknown application mode.");
    const settings = hostedSettings();
    const token = (await cookies()).get(cookieName(settings, "session"))?.value;
    const library = await privateLibrary(token);
    if (library) {
      return (
        <HostedViewerGate candidate={library.viewer} signOutCsrf={library.csrf}>
          <main className="hosted-account" aria-labelledby="private-library">
            <header>
              <strong>Archie</strong>
              <HostedSignOut csrf={library.csrf} />
            </header>
            <h1 id="private-library">Your model library</h1>
            <HostedCreate csrf={library.csrf} />
            <HostedImport />
            <LocalDrafts csrf={library.csrf} />
            {library.models.length ? (
              <ul aria-label="Private models">
                {library.models.map(({ id, name }) => (
                  <li key={id} className="hosted-library-row">
                    <a href={"/models/" + id}>{name}</a>
                    <HostedDelete modelId={id} name={name} csrf={library.csrf} />
                  </li>
                ))}
              </ul>
            ) : (
              <p>No models yet.</p>
            )}
          </main>
        </HostedViewerGate>
      );
    }
    const failure = (await searchParams).account === "failed";
    return (
      <main className="hosted-account" aria-labelledby="account-title">
        <header>
          <strong>Archie</strong>
        </header>
        <h1 id="account-title">Your architecture models</h1>
        <p>Sign in to see your private library.</p>
        {failure && <p role="alert">Could not sign in. Try again or recover access.</p>}
        <form method="post" action="/auth/sign-in">
          <button>Sign in</button>
        </form>
        <form method="post" action="/auth/register">
          <button>Create account</button>
        </form>
        <a href={settings.recoveryUrl} rel="noreferrer">
          Recover access
        </a>
      </main>
    );
  } catch {
    return (
      <main className="hosted-account">
        <h1>Archie</h1>
        <p role="alert">Private accounts are unavailable.</p>
      </main>
    );
  }
}

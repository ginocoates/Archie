import { UnsupportedArrowElbowError } from "@archie/model/schema";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { cookieName } from "../../../src/hosted/actions";
import { hostedSettings } from "../../../src/hosted/config";
import { isUuid } from "../../../src/hosted/model-contract";
import { readHostedModel } from "../../../src/hosted/model-store";
import HostedViewerGate from "../../../src/hosted/recovery/HostedViewerGate";
import HostedEditor from "../../../src/hosted/HostedEditor";
import "../../hosted.css";

export const dynamic = "force-dynamic";
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (process.env.ARCHIE_WEB_MODE !== "hosted" || !isUuid(id)) notFound();
  const model = await (async () => {
    try {
      const config = hostedSettings();
      return await readHostedModel((await cookies()).get(cookieName(config, "session"))?.value, id);
    } catch (error) {
      // The model store validates only after resolving an owned snapshot.
      return error instanceof UnsupportedArrowElbowError ? error.message : null;
    }
  })();
  if (!model) notFound();
  if (typeof model === "string")
    return (
      <main className="hosted-account">
        <h1>Could not open model</h1>
        <p role="alert">{model}</p>
        <a href="/">Return to model library</a>
      </main>
    );
  return (
    <HostedViewerGate candidate={model.viewer} signOutCsrf={model.csrf}>
      <HostedEditor initial={model} />
    </HostedViewerGate>
  );
}

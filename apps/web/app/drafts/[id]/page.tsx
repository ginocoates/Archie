import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { findSession, viewerBinding } from "../../../src/hosted/accounts";
import { cookieName } from "../../../src/hosted/actions";
import { hostedSettings } from "../../../src/hosted/config";
import { isUuid } from "../../../src/hosted/model-contract";
import HostedViewerGate from "../../../src/hosted/recovery/HostedViewerGate";
import VerifiedDraft from "../../../src/hosted/recovery/VerifiedDraft";
import "../../hosted.css";

export const dynamic = "force-dynamic";
export default async function DraftPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (process.env.ARCHIE_WEB_MODE !== "hosted" || !isUuid(id)) notFound();
  const found = await (async () => {
    try {
      const settings = hostedSettings();
      const token = (await cookies()).get(cookieName(settings, "session"))?.value;
      const session = await findSession(token);
      if (!token || !session) return null;
      return { viewer: viewerBinding(token, session.owner_id), csrf: session.csrf_token };
    } catch {
      return null;
    }
  })();
  if (!found) notFound();
  return (
    <HostedViewerGate candidate={found.viewer} signOutCsrf={found.csrf}>
      <VerifiedDraft key={id} id={id} />
    </HostedViewerGate>
  );
}

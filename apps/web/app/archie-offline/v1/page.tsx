import "../../hosted.css";

import OfflineEntry from "../../../src/hosted/recovery/OfflineEntry";

export const dynamic = "force-static";
export const metadata = {
  title: "Archie offline recovery",
  other: { "archie-recovery-drafts": "v1" },
};
export default function Page() {
  return <OfflineEntry />;
}

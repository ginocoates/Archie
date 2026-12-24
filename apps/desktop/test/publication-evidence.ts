import { appendFile } from "node:fs/promises";
import type { Fingerprint } from "../src/files";

type FileFacts = {
  scenario: string;
  checkpoint: string;
  prior: Fingerprint | null;
  installed: Fingerprint | null;
  displaced: Fingerprint | null;
  workingState: string;
  retry?: Fingerprint | null;
};

export async function recordPublicationEvidence(facts: FileFacts) {
  const destination = process.env.ARCHIE_PUBLICATION_EVIDENCE;
  if (destination)
    await appendFile(destination, JSON.stringify({ platform: process.platform, ...facts }) + "\n");
}

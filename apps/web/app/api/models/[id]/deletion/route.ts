import type { NextRequest } from "next/server";
import { isUuid } from "../../../../../src/hosted/model-contract";
import { readModelBody, unavailable } from "../../../../../src/hosted/model-input";
import { admit, response } from "../../../../../src/hosted/model-routes";
import {
  parseDeletionAction,
  reviewHostedDeletion,
} from "../../../../../src/hosted/model-deletion";

export const POST = (request: NextRequest, { params }: { params: Promise<{ id: string }> }) =>
  response(async () => {
    const { id } = await params;
    if (!isUuid(id)) throw unavailable();
    const auth = await admit(request);
    const { parsed } = await readModelBody(request, 2048);
    return reviewHostedDeletion(auth, id, parseDeletionAction(parsed));
  });

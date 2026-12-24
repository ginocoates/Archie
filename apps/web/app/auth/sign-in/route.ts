import type { NextRequest } from "next/server";
import { startAccount } from "../../../src/hosted/actions";
export const POST = (request: NextRequest) => startAccount(request, false);

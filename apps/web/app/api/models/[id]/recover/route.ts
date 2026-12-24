import type { NextRequest } from "next/server";
import { recoverModelRoute } from "../../../../../src/hosted/model-routes";

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return recoverModelRoute(request, (await params).id);
}

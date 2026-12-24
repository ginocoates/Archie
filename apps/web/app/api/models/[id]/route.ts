import type { NextRequest } from "next/server";
import { readModelRoute, saveModelRoute } from "../../../../src/hosted/model-routes";

type Props = { params: Promise<{ id: string }> };
export const GET = async (request: NextRequest, { params }: Props) =>
  readModelRoute(request, (await params).id);
export const POST = async (request: NextRequest, { params }: Props) =>
  saveModelRoute(request, (await params).id);

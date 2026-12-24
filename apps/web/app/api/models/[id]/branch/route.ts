import type { NextRequest } from "next/server";
import { openBranchRoute } from "../../../../../src/hosted/model-routes";

type Props = { params: Promise<{ id: string }> };
export const POST = async (request: NextRequest, { params }: Props) =>
  openBranchRoute(request, (await params).id);

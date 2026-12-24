import { NextRequest, NextResponse } from "next/server";
import { findSession, viewerBinding } from "../../../src/hosted/accounts";
import { cookieName } from "../../../src/hosted/actions";
import { hostedSettings } from "../../../src/hosted/config";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" };
export async function GET(request: NextRequest) {
  if (process.env.ARCHIE_WEB_MODE !== "hosted")
    return new NextResponse(null, { status: 404, headers });
  try {
    const token = request.cookies.get(cookieName(hostedSettings(), "session"))?.value;
    const session = await findSession(token);
    if (!token || !session) return new NextResponse(null, { status: 401, headers });
    return NextResponse.json(
      {
        ...viewerBinding(token, session.owner_id),
        ...(request.nextUrl.searchParams.get("write") === "1" ? { csrf: session.csrf_token } : {}),
      },
      { headers },
    );
  } catch {
    return new NextResponse(null, { status: 503, headers });
  }
}

import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export function GET(request: NextRequest) {
  const url = new URL(request.url);
  url.pathname = "/api/admin/income-breakdown";
  return NextResponse.redirect(url, { status: 308 });
}

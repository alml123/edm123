import { NextResponse, type NextRequest } from "next/server";
import { createStore, listStores } from "@ermes/db";
import { authenticateBrowser } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    await authenticateBrowser(request);
    return NextResponse.json({ stores: await listStores() });
  } catch {
    return NextResponse.json(
      { message: "Authentication required" },
      { status: 401 },
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    await authenticateBrowser(request);
    const raw = await request.text();
    if (raw.length > 4096)
      return NextResponse.json(
        { message: "Request too large" },
        { status: 413 },
      );
    const body = raw ? JSON.parse(raw) : {};
    return NextResponse.json(await createStore(body), { status: 201 });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Could not create store";
    return NextResponse.json(
      { message },
      { status: message === "Authentication required" ? 401 : 400 },
    );
  }
}

import { NextResponse, type NextRequest } from "next/server";
import {
  getStore,
  getStoreCredential,
  renameStore,
  saveStoreIntegrations,
  saveStoreMerchant,
  setStoreDeliveryEnabled,
} from "@ermes/db";
import { connectShopifyStore, setStoreConnectorEnabled } from "@ermes/shopify";
import { authenticateBrowser } from "@/lib/session";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ storeId: string }> };

export async function GET(request: NextRequest, { params }: Params) {
  try {
    await authenticateBrowser(request);
    const { storeId } = await params;
    return NextResponse.json(await getStore(storeId));
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Could not load store";
    return NextResponse.json(
      { message },
      {
        status:
          message === "Authentication required"
            ? 401
            : message === "Store not found"
              ? 404
              : 400,
      },
    );
  }
}

export async function POST(request: NextRequest, { params }: Params) {
  try {
    await authenticateBrowser(request);
    const { storeId } = await params;
    const raw = await request.text();
    if (raw.length > 8192)
      return NextResponse.json(
        { message: "Request too large" },
        { status: 413 },
      );
    const { action, value } = JSON.parse(raw);
    if (action === "merchant")
      return NextResponse.json(await saveStoreMerchant(storeId, value));
    if (action === "rename")
      return NextResponse.json(await renameStore(storeId, value?.name));
    if (action === "integrations")
      return NextResponse.json(await saveStoreIntegrations(storeId, value));
    if (action === "connect-shopify")
      return NextResponse.json(await connectShopifyStore(storeId, value));
    if (action === "shopify-sync") {
      if (typeof value?.enabled !== "boolean")
        throw new Error("Choose a sync setting");
      await setStoreConnectorEnabled(storeId, value.enabled);
      return NextResponse.json(await getStore(storeId));
    }
    if (action === "delivery") {
      if (typeof value?.enabled !== "boolean")
        throw new Error("Choose a delivery setting");
      if (value.enabled) {
        const current = await getStore(storeId);
        if (
          !current.merchant ||
          !(await getStoreCredential(storeId, "resendApiKey")) ||
          value.confirmedSender !== true
        )
          throw new Error(
            "Save your sender and Resend API key, then confirm the sender domain is verified",
          );
      }
      return NextResponse.json(
        await setStoreDeliveryEnabled(
          storeId,
          value.enabled,
          value.confirmedSender === true,
        ),
      );
    }
    return NextResponse.json(
      { message: "Unknown store action" },
      { status: 404 },
    );
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Could not update store";
    return NextResponse.json(
      { message },
      {
        status:
          message === "Authentication required"
            ? 401
            : message === "Store not found"
              ? 404
              : 400,
      },
    );
  }
}

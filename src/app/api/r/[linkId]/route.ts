import { NextResponse } from "next/server";
import { captureAffiliateLinkClicked } from "@/lib/affiliate/events";
import {
  lookupAffiliateLinkEvent,
  persistAffiliateClick,
} from "@/lib/affiliate/persist";
import {
  appendAffiliateSubId,
  parseAffiliateNetwork,
} from "@/lib/affiliate/redirect-url";
import { buildAffiliateProviderRegistry } from "@/lib/affiliate/registry-factory";
import { captureServerException } from "@/lib/telemetry/server-exception";
import type { AffiliateNetwork } from "@/lib/affiliate/types";

const LINK_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function extractClientIp(request: Request): string | undefined {
  const forwarded = request.headers.get("x-forwarded-for");

  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) {
      return first;
    }
  }

  const real = request.headers.get("x-real-ip");
  return real?.trim() || undefined;
}

function notFound(): Response {
  return new NextResponse(null, { status: 404 });
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ linkId: string }> | { linkId: string } }
) {
  const routeParams = await params;
  const linkId = routeParams.linkId;

  if (!LINK_ID_PATTERN.test(linkId)) {
    return notFound();
  }

  const url = new URL(request.url);
  const network = parseAffiliateNetwork(url.searchParams.get("net"));

  if (!network) {
    return notFound();
  }

  let networksShown: AffiliateNetwork[];
  let queryUsed: string;
  let userId: string;

  try {
    const event = await lookupAffiliateLinkEvent(linkId);

    if (!event) {
      return notFound();
    }

    if (
      !event.networksShown.includes(network as unknown as string) ||
      !event.queryUsed
    ) {
      return notFound();
    }

    networksShown = event.networksShown as AffiliateNetwork[];
    queryUsed = event.queryUsed;
    userId = event.userId;
  } catch (error) {
    await captureServerException(error, {
      source: "api-route",
      feature: "teller-agent",
      route: "/r/[linkId]",
      functionName: "GET",
      sentry: {
        tags: {
          "api.failure_code": "affiliate_redirect_lookup_failed",
        },
      },
    });

    return new NextResponse(null, { status: 500 });
  }

  void networksShown;

  let finalUrl: string;

  try {
    const registry = buildAffiliateProviderRegistry();
    const provider = registry.getProvider(network);

    if (!provider) {
      console.warn(
        "[affiliate][redirect] provider_unavailable",
        { network }
      );
      return notFound();
    }

    const resolved = await provider.resolveLink(queryUsed);
    finalUrl = appendAffiliateSubId(network, resolved.url, linkId);
  } catch (error) {
    await captureServerException(error, {
      source: "api-route",
      feature: "teller-agent",
      route: "/r/[linkId]",
      functionName: "GET",
      sentry: {
        tags: {
          "api.failure_code": "affiliate_redirect_resolve_failed",
          "affiliate.network": network,
        },
      },
    });

    return new NextResponse(null, { status: 500 });
  }

  const ip = extractClientIp(request);
  const userAgent = request.headers.get("user-agent") ?? undefined;

  void Promise.allSettled([
    persistAffiliateClick({ linkId, network, ip, userAgent }).catch(error => {
      void captureServerException(error, {
        source: "api-route",
        feature: "teller-agent",
        route: "/r/[linkId]",
        functionName: "GET",
        sentry: {
          tags: {
            "api.failure_code": "affiliate_click_persist_failed",
            "affiliate.network": network,
          },
        },
      });
    }),
  ]);

  captureAffiliateLinkClicked({
    linkId,
    networkClicked: network,
    userId,
  });

  return NextResponse.redirect(finalUrl, 302);
}

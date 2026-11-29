import { createFlagsDiscoveryEndpoint, getProviderData } from "flags/next";
import * as flags from "@/lib/flags";

/**
 * Flags Explorer discovery (Vercel Toolbar). The SDK verifies the caller's
 * Vercel-signed token itself, so the session proxy lets this path through.
 */
export const GET = createFlagsDiscoveryEndpoint(async () => getProviderData(flags));

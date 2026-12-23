import { verifyToken } from "@clerk/backend";
import { z } from "zod";
import { CLERK_JWT_KEY } from "@/web/clerk";

const Claims = z.object({ email: z.email(), email_verified: z.literal(true) });

/** The email that Clerk verified for this visitor. It throws unless Clerk signed it, for this site, just now. */
export async function verifiedEmail(token: string, site: string, jwtKey = CLERK_JWT_KEY): Promise<string> {
  return Claims.parse(await verifyToken(token, { jwtKey, authorizedParties: [site] })).email;
}

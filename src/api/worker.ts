import { neon } from "@neondatabase/serverless";
import { captureException, withSentry } from "@sentry/cloudflare";
import { CaseStore } from "@/cases/store";
import { type Ask, createAsk } from "@/models/ask";
import { NO_RECORDINGS, recordedFirst, replayAsk } from "@/models/replay";
import { ModelError } from "@/models/types";
import { type AiBinding, workersAi } from "@/models/workers-ai";
import { REPORT_NO_DATA } from "@/web/privacy";
import { handle } from "./handle";
import { openPublished } from "./published";
import published from "./published.json";
import { verifiedEmail } from "./sign-in";

interface Env {
  DATABASE_URL: string;
  SENTRY_DSN?: string;
  LIMIT: RateLimit;
  /** The live agent has a daily allowance, so one visitor gets fewer of its answers. */
  AGENT_LIMIT: RateLimit;
  AI: AiBinding;
}
interface RateLimit {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

const { programs, readRecording } = openPublished(published);
const recorded = replayAsk(readRecording);

function liveAsk(env: Env, visitor: string): Ask {
  const live = createAsk(
    { openai: workersAi(env.AI) },
    { mode: "live", recordings: NO_RECORDINGS, timeoutMs: 40_000, attempts: 2, backoffMs: 500 },
  );
  return async (vendor, request) => {
    const { success } = await env.AGENT_LIMIT.limit({ key: visitor });
    if (!success) throw new ModelError("This visitor asked the live agent too often", vendor, false);
    try {
      return await live(vendor, request);
    } catch (error) {
      // The case goes on without the agent, so nobody would notice.
      captureException(error, { level: "warning", tags: { purpose: request.purpose } });
      throw error;
    }
  };
}

const site = {
  async fetch(request: Request, env: Env): Promise<Response> {
    try {
      const visitor = request.headers.get("cf-connecting-ip") ?? "local";
      return await handle(request, {
        programs,
        investigator: {
          ask: recordedFirst(recorded, liveAsk(env, visitor), "openai"),
          vendor: "anthropic",
          mostTests: 4,
        },
        store: new CaseStore(neon(env.DATABASE_URL)),
        verifiedEmail,
        allow: async (key) => (await env.LIMIT.limit({ key })).success,
      });
    } catch (error) {
      console.error(error);
      captureException(error);
      return Response.json(
        { error: "Something went wrong on our side. Your case is safe. Try again." },
        { status: 500 },
      );
    }
  },
};

export default withSentry(
  ({ SENTRY_DSN }: Env) => ({
    dsn: SENTRY_DSN ?? "", // Without an address the SDK sends nothing.
    environment: "worker",
    dataCollection: REPORT_NO_DATA,
    maxBreadcrumbs: 0,
    tracesSampleRate: 0,
  }),
  site,
);

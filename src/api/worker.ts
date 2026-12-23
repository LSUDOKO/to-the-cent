import { neon } from "@neondatabase/serverless";
import { CaseStore } from "@/cases/store";
import { replayAsk } from "@/models/replay";
import { handle } from "./handle";
import { openPublished } from "./published";
import published from "./published.json";

interface Env {
  DATABASE_URL: string;
  LIMIT: { limit(options: { key: string }): Promise<{ success: boolean }> };
}

const { programs, readRecording } = openPublished(published);
const investigator = { ask: replayAsk(readRecording), vendor: "anthropic", mostTests: 5 } as const;

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    try {
      return await handle(request, {
        programs,
        investigator,
        store: new CaseStore(neon(env.DATABASE_URL)),
        allow: async (key) => (await env.LIMIT.limit({ key })).success,
      });
    } catch (error) {
      console.error(error);
      return Response.json(
        { error: "Something went wrong on our side. Your case is safe. Try again." },
        { status: 500 },
      );
    }
  },
};

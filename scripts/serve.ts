import { join, normalize } from "node:path";
import { handle } from "@/api/handle";
import { openPublished } from "@/api/published";
import published from "@/api/published.json";
import { verifiedEmail } from "@/api/sign-in";
import { CaseStore } from "@/cases/store";
import { replayAsk } from "@/models/replay";

/** The website on this machine: the same pages and API as the live site, with a SQLite file for the cases. */
const sql = new Bun.SQL(process.env.DATABASE_URL ?? "sqlite:///tmp/to-the-cent.db");
await sql.file("migrations/0001_case_events.sql");
const { programs, readRecording } = openPublished(published);
const services = {
  programs,
  investigator: { ask: replayAsk(readRecording), vendor: "anthropic", mostTests: 5 } as const,
  store: new CaseStore(sql),
  verifiedEmail,
  allow: async () => true,
};

async function page(pathname: string): Promise<Response> {
  const path = join("out", normalize(pathname === "/" ? "/index" : pathname));
  for (const candidate of [path, `${path}.html`]) {
    const file = Bun.file(candidate);
    if (await file.exists()) return new Response(file);
  }
  return new Response(Bun.file("out/404.html"), { status: 404 });
}

const server = Bun.serve({
  port: Number(process.env.PORT ?? 8787),
  fetch: (request) => {
    const { pathname } = new URL(request.url);
    return pathname.startsWith("/api/") ? handle(request, services) : page(decodeURIComponent(pathname));
  },
});
process.stdout.write(`Open ${server.url}\n`);

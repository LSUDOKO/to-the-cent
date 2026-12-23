import { z } from "zod";
import { CaseEvent, type CaseState } from "@/cases/case";
import { replay } from "@/cases/state";

const Problem = z.object({ error: z.string() });
const CaseFile = z.object({
  id: z.string(),
  history: z.array(z.object({ seq: z.number(), at: z.string(), event: CaseEvent })),
});
export interface CaseRecord extends z.infer<typeof CaseFile> {
  state: CaseState;
}

/** The page works out the state from the log with the same code as the server, so they cannot differ. */
function read(file: z.infer<typeof CaseFile>): CaseRecord {
  const state = replay(file.history.map(({ event }) => event));
  if (!state) throw new Error("The server sent a case without events");
  return { ...file, state };
}

/** Something the server refused, in words meant for the visitor. */
export class ApiProblem extends Error {
  override name = "ApiProblem";
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function call(path: string, body?: unknown): Promise<unknown> {
  const response = await fetch(`/api/${path}`, {
    ...(body === undefined ? {} : { method: "POST", body: JSON.stringify(body) }),
  });
  const answer: unknown = await response.json().catch(() => null);
  if (response.ok) return answer;
  const problem = Problem.safeParse(answer).data?.error ?? "The server did not answer. Try again.";
  throw new ApiProblem(problem, response.status);
}

export const listCases = async (): Promise<CaseRecord[]> =>
  z
    .array(CaseFile)
    .parse(await call("cases"))
    .map(read);
export const readCase = async (id: string): Promise<CaseRecord> =>
  read(CaseFile.parse(await call(`cases/${encodeURIComponent(id)}`)));
export const postCase = async (path: string, body: unknown): Promise<CaseRecord> =>
  read(CaseFile.parse(await call(path, body)));

export const problemText = (error: unknown): string =>
  error instanceof ApiProblem ? error.message : "The server could not be reached. Check your connection and try again.";

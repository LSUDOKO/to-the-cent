import type { ExhaustiveDataCollection } from "@sentry/cloudflare";

/**
 * An error report says what broke and where in the code. It carries no name, letter, amount, address
 * or cookie. The type makes the build fail when Sentry adds a category that nobody has decided on.
 */
export const REPORT_NO_DATA = {
  userInfo: false,
  cookies: false,
  httpHeaders: { request: false, response: false },
  httpBodies: [],
  urlQueryParams: false,
  graphQL: { document: false, variables: false },
  genAI: { inputs: false, outputs: false },
  mcp: { inputs: false, outputs: false },
  databaseQueryData: false,
  queues: false,
  stackFrameVariables: false,
  frameContextLines: 5,
} satisfies ExhaustiveDataCollection;

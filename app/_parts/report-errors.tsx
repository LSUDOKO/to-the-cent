"use client";
import { useEffect } from "react";
import { REPORT_NO_DATA } from "@/web/privacy";

/** The key only allows sending. Copies of this site on another address report nothing. */
const SITE = "to-the-cent.adoranto737.workers.dev";
const DSN = "https://a96283fc9ee07bc2f12cb034f621f8ab@o4511904490717184.ingest.us.sentry.io/4512651975196672";

export function ReportErrors() {
  useEffect(() => {
    if (window.location.hostname !== SITE) return;
    // Loaded after the page works, so that it never delays the page.
    import("@sentry/browser").then(({ init }) =>
      init({ dsn: DSN, environment: "browser", dataCollection: REPORT_NO_DATA, maxBreadcrumbs: 0 }),
    );
  }, []);
  return null;
}

import { NextResponse } from "next/server";
import { isValidInternalApiKey } from "../../../../../lib/daily-ideas-telegram-account-core";
import { cleanUpDeletedAccounts } from "../../../../../lib/ppv/commerce-inbox.server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

function json(payload: unknown, status = 200) {
  return NextResponse.json(payload, {
    status,
    headers: {
      "Cache-Control": "no-store, max-age=0",
      "X-Robots-Tag": "noindex, nofollow",
    },
  });
}

/**
 * Second look at deleted accounts. Off unless PPV_COMMERCE_INBOX_CLEANUP is
 * `report` or `apply`, set for each environment. Answers with counts only.
 */
export async function GET(request: Request) {
  const authorization = request.headers.get("authorization");
  if (!isValidInternalApiKey(authorization, process.env.CRON_SECRET)) {
    return json({ error: "Unauthorized" }, 401);
  }
  const mode = process.env.PPV_COMMERCE_INBOX_CLEANUP?.trim().toLowerCase();
  if (mode !== "report" && mode !== "apply") return json({ ok: true, mode: "off" });
  try {
    const report = await cleanUpDeletedAccounts({ apply: mode === "apply" });
    if (report.failed > 0) {
      console.error("ppv_inbox_cleanup_incomplete", { failed: report.failed });
    }
    return json({ ok: report.failed === 0, mode, ...report }, report.failed ? 500 : 200);
  } catch (error) {
    console.error("ppv_inbox_cleanup_failed", {
      name: error instanceof Error ? error.name : "Error",
    });
    return json({ error: "Cleanup failed." }, 500);
  }
}

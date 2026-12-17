import { requireAdminMutation, requireAdminSession } from "@/lib/admin-auth";
import { memoFailure, memoJson, readMemoJson, rejectMemoHead } from "@/lib/birthday-memo-http";
import { parseAdminChange, parseQuery } from "@/lib/christmas-input";
import { christmasStore } from "@/lib/christmas-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const HEAD = rejectMemoHead;

export async function GET(request: Request) {
  try {
    await requireAdminSession(request.headers);
    const data = await christmasStore().list(parseQuery(request.url, true), null);
    return memoJson({ ok: true, ...data });
  } catch (error) { return memoFailure(error); }
}

export async function POST(request: Request) {
  try {
    await requireAdminMutation(request);
    const change = parseAdminChange(await readMemoJson(request));
    await christmasStore().moderate(change);
    return memoJson({ ok: true });
  } catch (error) { return memoFailure(error); }
}

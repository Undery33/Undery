import { createHash, randomBytes } from "node:crypto";
import { sameAdminOrigin } from "@/lib/admin-auth";
import { memoClientAddress, memoFailure, memoJson, readMemoJson, rejectMemoHead } from "@/lib/birthday-memo-http";
import { MemoError } from "@/lib/birthday-memo-validation";
import { parseQuery, parseQuestion } from "@/lib/christmas-input";
import { christmasStore } from "@/lib/christmas-store";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const HEAD = rejectMemoHead;

// A per-browser secret allows anonymous edits without publishing an edit token in a feed or URL.
function browser(request: Request) {
  const site = new URL(process.env.SITE_URL ?? "");
  const secure = site.protocol === "https:";
  const local = process.env.NODE_ENV === "development" && ["localhost","127.0.0.1","[::1]"].includes(site.hostname);
  if ((!secure && !(local && site.protocol === "http:")) || site.username || site.password ||
      site.pathname !== "/" || site.search || site.hash) throw new Error("Invalid origin");
  const name = (secure ? "__Host-" : "") + "undery-christmas";
  const matches = (request.headers.get("cookie") ?? "").split(";").map(s => s.trim()).filter(s => s.startsWith(name + "="));
  const raw = matches.length === 1 ? matches[0].slice(name.length + 1) : "";
  const known = /^[A-Za-z0-9_-]{43}$/u.test(raw);
  const token = known ? raw : randomBytes(32).toString("base64url");
  const owner = createHash("sha256").update("christmas:" + token).digest("hex");
  const cookie = name + "=" + token + "; Path=/; HttpOnly; SameSite=Lax; Max-Age=31536000" + (secure ? "; Secure" : "");
  return { owner, known, cookie, origin: site.origin };
}

export async function GET(request: Request) {
  try {
    const query = parseQuery(request.url);
    const { owner, known, cookie } = browser(request);
    const feed = await christmasStore().list(query, owner);
    const response = memoJson({ ok: true, ...feed });
    if (!known) response.headers.set("Set-Cookie", cookie);
    return response;
  } catch (error) { return memoFailure(error); }
}

export async function POST(request: Request) {
  try {
    const { origin, known, owner } = browser(request);
    if (!sameAdminOrigin(request.headers, origin)) throw new MemoError("forbidden_origin", 403, "허용되지 않은 요청입니다.");
    if (!known) throw new MemoError("cookie_required", 403, "쿠키를 허용하고 트리를 새로고침해 주세요.");
    const change = parseQuestion(await readMemoJson(request));
    const store = christmasStore();
    await store.limit(memoClientAddress(request));
    return memoJson({ ok: true, ...await store.change(change, owner) });
  } catch (error) { return memoFailure(error); }
}

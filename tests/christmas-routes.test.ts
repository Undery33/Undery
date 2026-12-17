import { createHash, randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET, POST } from "@/app/api/christmas/questions/route";
import { GET as adminList, POST as adminPost } from "@/app/api/christmas/admin/route";

const store = vi.hoisted(() => ({ list: vi.fn(), limit: vi.fn(), change: vi.fn(), moderate: vi.fn() }));
const auth = vi.hoisted(() => ({ query: vi.fn() }));
vi.mock("@/lib/christmas-store", () => ({ christmasStore: () => store }));
vi.mock("@/lib/birthday-memo-store", () => ({ getBirthdayMemoPool: () => auth }));

const origin = "https://example.test";
const url = origin + "/api/christmas/questions";
const admin = origin + "/api/christmas/admin";
const text = { action: "create", requestId: randomUUID(), text: "첫눈이 오면?", ornament: 0 };
const owner = "__Host-undery-christmas=" + "b".repeat(43);
const session = "__Host-undery-session=" + "s".repeat(43);
const csrfToken = "c".repeat(43);
const reply = { action: "answer", id: "1", revision: 1, answer: "눈사람!" };
function post(path: string, body: unknown, extra: Record<string, string> = {}) {
  return new Request(path, {
    method: "POST", body: JSON.stringify(body),
    headers: { origin, "content-type": "application/json", cookie: owner, ...extra },
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("SITE_URL", origin);
  vi.stubEnv("DATABASE_URL", "postgresql://localhost/test");
  vi.stubEnv("BIRTHDAY_MEMO_ENABLED", "true");
  vi.stubEnv("BIRTHDAY_MEMO_TRUST_PROXY", "false");
  vi.stubEnv("GITHUB_CLIENT_ID", "test-client");
  vi.stubEnv("GITHUB_CLIENT_SECRET", "test-secret");
  vi.stubEnv("ADMIN_GITHUB_ID", "12345");
  auth.query.mockResolvedValue({ rows: [{ githubUserId:"12345", csrfToken, expiresAt:new Date(Date.now()+60000) }] });
  store.list.mockResolvedValue({ entries: [], total: 0, pages: 1, page: 0 });
  store.change.mockResolvedValue({ id: "1", page: 0 });
});
afterEach(() => { vi.unstubAllEnvs(); });

describe("Christmas public feed", () => {
  it("uses a host-only private cookie and only passes its digest to storage", async () => {
    const res = await GET(new Request(url));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toContain("no-store");
    const cookie = res.headers.getSetCookie()[0];
    expect(cookie).toMatch(/^__Host-undery-christmas=[A-Za-z0-9_-]{43}; Path=\/; HttpOnly; SameSite=Lax; Max-Age=31536000; Secure$/u);
    const token = cookie.split(";")[0].split("=")[1];
    const key = createHash("sha256").update("christmas:" + token).digest("hex");
    expect(store.list).toHaveBeenCalledWith({ view: "tree", page: null }, key);
    expect(await res.text()).not.toContain(token);
    const created = await POST(post(url, text, { cookie: cookie.split(";")[0], "x-undery-client-ip":"192.0.2.5" }));
    expect(created.status).toBe(200);
    expect(store.limit).toHaveBeenCalledWith("shared");
    expect(store.change).toHaveBeenCalledWith({ ...text, author:"" }, key);
  });

  it.each(["page=-1", "page=1&page=0", "view=waiting", "owner_key=other", "view=mine&view=tree"])("rejects %s", async query => {
    expect((await GET(new Request(url + "?" + query))).status).toBe(400);
    expect(store.list).not.toHaveBeenCalled();
  });

  it("refuses cross-origin posts, missing or repeated cookies and unexpected payloads", async () => {
    const rejected: Record<string, string>[] = [{ origin:"https://other.test" }, { "sec-fetch-site":"same-site" },
      { cookie:"" }, { cookie:owner + "; " + owner }];
    for (const headers of rejected) {
      expect((await POST(post(url,text,headers))).status).toBe(403);
    }
    expect((await POST(post(url,text,{ "content-type":"text/plain" }))).status).toBe(415);
    expect((await POST(post(url,"x".repeat(17000)))).status).toBe(413);
    for (const change of [{ answer:"임의 답변" }, { ornament:9 }, { author:"a".repeat(13) },
      { text:"x".repeat(201) }, { text:"\u200b" }, { text:"\ud800" }, { requestId:"bad" }]) {
      expect((await POST(post(url,{...text,...change}))).status).toBe(400);
    }
    expect(store.change).not.toHaveBeenCalled();
  });
});

describe("Christmas owner moderation", () => {
  it("requires a live owner session, same origin and its matching CSRF token", async () => {
    expect((await adminList(new Request(admin))).status).toBe(401);
    expect((await adminPost(post(admin, reply))).status).toBe(401);
    expect((await adminPost(post(admin, reply,{cookie:session}))).status).toBe(403);
    const headers = { cookie:session, "x-csrf-token":csrfToken };
    expect((await adminPost(post(admin,reply,{...headers,origin:"https://other.test"}))).status).toBe(403);
    auth.query.mockResolvedValueOnce({ rows:[{ githubUserId:"999", csrfToken, expiresAt:new Date(Date.now()+60000) }] });
    expect((await adminPost(post(admin,reply,headers))).status).toBe(401);
    for (const change of [{ id:"9223372036854775808" }, { answer:" " }, { answer:"x".repeat(1001) },
      { revision:0 }, { action:"hide" }]) {
      expect((await adminPost(post(admin,{...reply,...change},headers))).status).toBe(400);
    }
    expect(store.moderate).not.toHaveBeenCalled();
    expect((await adminPost(post(admin,reply,headers))).status).toBe(200);
    expect(store.moderate).toHaveBeenCalledWith(reply);
    expect((await adminList(new Request(admin, {headers}))).status).toBe(200);
    expect(store.list).toHaveBeenCalledWith({view:"waiting",page:0},null);
  });
});

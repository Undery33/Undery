import { createHash } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { unzipSync } from "fflate";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { galleryFile } from "@/lib/vrchat-media-http";
import { GET as download } from "@/app/api/vrchat/birthday/download/route";

const f = vi.hoisted(() => ({
  video: "00000000-0000-4000-8000-000000000001",
  photo: "00000000-0000-4000-8000-000000000002",
  local: "00000000-0000-4000-8000-000000000003",
  file: vi.fn(), dir: vi.fn(), photos: vi.fn(), fetch: vi.fn(),
}));
vi.mock("@/lib/vrchat-media-store", () => ({ getGalleryStore: () => ({ file: f.file }), mediaDirectory: f.dir }));
vi.mock("@/lib/birthday-album", () => ({ birthdayPhotos: f.photos }));
vi.mock("@/lib/vrchat-media-pilot.json", async () => {
  const { createHash } = await import("node:crypto");
  const hash = (s: string) => createHash("sha256").update(s).digest("hex");
  const image = { size: 5, mime: "image/png", sha256: hash("photo") };
  const thumbnail = { size: 3, mime: "image/webp", sha256: hash("img") };
  return { default: {
    [hash("video:" + f.video)]: { original: { size: 10, mime: "video/mp4", sha256: hash("0123456789") }, thumbnail },
    [hash("birthday:" + f.photo)]: { original: image, thumbnail },
  } };
});

const digest = (s: string) => createHash("sha256").update(s).digest("hex");
const request = (options?: RequestInit) => new Request("https://undery.link/unused", options);
const meta = (content: string, mime: string) => ({
  "Content-Type": mime, "Content-Length": String(content.length), "x-amz-meta-sha256": digest(content),
});
const original = meta("0123456789", "video/mp4");
const video = { type: "video", mime: "video/mp4", tags: [] };
const cdn = "https://media.undery.link/vrchat/pilot/v1/";
let root: string;

beforeEach(async () => {
  vi.resetAllMocks();
  vi.stubGlobal("fetch", f.fetch);
  vi.stubEnv("VRCHAT_MEDIA_PILOT", "");
  root = await mkdtemp(join(tmpdir(), "undery-pilot-"));
  f.dir.mockReturnValue(root);
  f.file.mockResolvedValue(video);
  f.photos.mockResolvedValue([{ id: f.photo, alt: "생일.png" }, { id: f.local, alt: "다른 사진.png" }]);
  for (const id of [f.video, f.photo, f.local]) {
    await mkdir(join(root, id));
    await writeFile(join(root, id, "original"), id === f.video ? "abcdefghij" : "local");
  }
});

afterEach(async () => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  await rm(root, { recursive: true, force: true });
});

it("checks publication before contacting the CDN and leaves unlisted IDs and changed albums on disk", async () => {
  f.file.mockResolvedValueOnce(undefined);
  expect((await galleryFile(request(), f.video, "original")).status).toBe(404);
  expect((await galleryFile(request(), f.video, "../original")).status).toBe(404);
  expect(await (await galleryFile(request(), f.local, "original")).text()).toBe("local");
  f.file.mockResolvedValueOnce({ type: "photo", mime: "image/png", tags: [] });
  expect(await (await galleryFile(request(), f.photo, "original")).text()).toBe("local");
  f.file.mockResolvedValueOnce({ ...video, tags: ["birthday-art"] });
  expect(await (await galleryFile(request(), f.video, "original")).text()).toBe("abcdefghij");
  vi.stubEnv("VRCHAT_MEDIA_PILOT", "off");
  expect(await (await galleryFile(request(), f.video, "original")).text()).toBe("abcdefghij");
  expect(f.fetch).not.toHaveBeenCalled();
});

it("redirects only the checked variant to the fixed origin and never propagates credentials", async () => {
  f.fetch.mockResolvedValueOnce(new Response(null, { headers: original }));
  const r = await galleryFile(request({ headers: { Cookie: "private", Authorization: "private" } }), f.video, "original");
  expect(r.status).toBe(307);
  expect(r.headers.get("cache-control")).toBe("no-store");
  expect(r.headers.get("location")).toBe(cdn + digest(f.video) + "/original-" + digest("0123456789"));
  expect(f.fetch).toHaveBeenCalledWith(r.headers.get("location"),
    expect.objectContaining({ method: "HEAD", redirect: "error", cache: "no-store", headers: {} }));
  f.fetch.mockResolvedValueOnce(new Response(null, { headers: meta("img", "image/webp") }));
  const thumb = await galleryFile(request(), f.video, "thumbnail");
  expect(thumb.headers.get("location")).toBe(cdn + digest(f.video) + "/thumbnail-" + digest("img"));
});

it("retains HEAD, normalized partial video ranges and local 416 responses", async () => {
  f.fetch.mockResolvedValueOnce(new Response(null, { headers: original }));
  const head = await galleryFile(request({ method: "HEAD" }), f.video, "original");
  expect(head.status).toBe(200);
  expect(head.headers.get("content-length")).toBe("10");
  expect(head.body).toBeNull();
  f.fetch.mockResolvedValueOnce(new Response("789", { status: 206, headers: {
    ...original, "Content-Range": "bytes 7-9/10", "Content-Length": "3",
  } }));
  const range = await galleryFile(request({ headers: { Range: "bytes=-3" } }), f.video, "original");
  expect(range.status).toBe(206);
  expect(range.headers.get("content-range")).toBe("bytes 7-9/10");
  expect(await range.text()).toBe("789");
  expect(f.fetch.mock.calls[1][1].headers).toEqual({ Range: "bytes=7-9" });
  const invalid = await galleryFile(request({ headers: { Range: "bytes=11-" } }), f.video, "original");
  expect(invalid.status).toBe(416);
  expect(f.fetch).toHaveBeenCalledTimes(2);
});

it("uses the local copy for an unavailable, mismatched or incorrectly ranged CDN response", async () => {
  f.fetch.mockRejectedValueOnce(new Error("timeout"))
    .mockResolvedValueOnce(new Response(null, { status: 403 }))
    .mockResolvedValueOnce(new Response(null, { headers: { ...original, "Content-Length": "9" } }))
    .mockResolvedValueOnce(new Response(null, { headers: { ...original, "Content-Type": "text/html" } }))
    .mockResolvedValueOnce(new Response(null, { headers: { ...original, "x-amz-meta-sha256": digest("wrong") } }));
  for (let i = 0; i < 5; i++) {
    const response = await galleryFile(request(), f.video, "original");
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.text()).toBe("abcdefghij");
  }
  f.fetch.mockResolvedValueOnce(new Response("123", { status: 206, headers: {
    ...original, "Content-Range": "bytes 1-3/10", "Content-Length": "3",
  } }));
  const range = await galleryFile(request({ headers: { Range: "bytes=0-2" } }), f.video, "original");
  expect(await range.text()).toBe("abc");
  expect(range.status).toBe(206);
});

const zip = (ids?: string) => download(new Request("https://undery.link/api/vrchat/birthday/download" +
  (ids ? "?ids=" + ids : "")));
it("streams single, mixed and full albums with the original Korean filenames", async () => {
  for (const ids of [f.photo, [f.local, f.photo].join(","), undefined]) {
    f.fetch.mockResolvedValueOnce(new Response("photo", { headers: meta("photo", "image/png") }));
    const archive = await zip(ids);
    const files = unzipSync(new Uint8Array(await archive.arrayBuffer()));
    expect(Buffer.from(files["생일.png"]).toString()).toBe("photo");
    if (ids === f.photo) expect(Object.keys(files)).toHaveLength(1);
    else expect(Buffer.from(files["다른 사진.png"]).toString()).toBe("local");
  }
  expect((await zip(f.video)).status).toBe(404);
  expect(f.fetch).toHaveBeenCalledTimes(3);
});

it.each(["wrong", "cut", "oversize"])("rejects %s CDN bytes before writing to ZIP", async content => {
  f.fetch.mockResolvedValueOnce(new Response(content, { headers: meta("photo", "image/png") }));
  const files = unzipSync(new Uint8Array(await (await zip(f.photo)).arrayBuffer()));
  expect(Buffer.from(files["생일.png"]).toString()).toBe("local");
});

import { createHash } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { unzipSync } from "fflate";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { galleryFile } from "@/lib/vrchat-media-http";
import { GET as download } from "@/app/api/vrchat/birthday/download/route";
import { GET as image } from "@/app/api/site-image/route";
import { GET as banner } from "@/app/api/vrchat/birthday/banner/route";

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
    [hash("static:/vrchat/assets/avatar.png")]: { original: image },
    [hash("static:/_next/static/media/docker.test.svg")]: { original: { ...image, mime: "image/svg+xml" } },
    [hash("static:/vrchat/christmas/assets/tree.webp")]: { original: thumbnail },
    [hash("gallery:" + f.local)]: { thumbnail },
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

it("streams the verified variant without disclosing the upstream URL or forwarding credentials", async () => {
  f.fetch.mockResolvedValueOnce(new Response("0123456789", { headers: { ...original, "x-amz-version-id": "private" } }));
  const r = await galleryFile(request({ headers: { Cookie: "private", Authorization: "private" } }), f.video, "original");
  expect(r.status).toBe(200);
  expect(r.headers.get("cache-control")).toBe("no-store");
  expect(r.headers.get("location")).toBeNull();
  expect(r.headers.get("x-amz-version-id")).toBeNull();
  expect(await r.text()).toBe("0123456789");
  expect(f.fetch).toHaveBeenCalledWith(cdn + digest(f.video) + "/original-" + digest("0123456789"),
    expect.objectContaining({ method: "GET", redirect: "error", cache: "no-store", headers: { "Accept-Encoding": "identity" } }));
  f.fetch.mockResolvedValueOnce(new Response("img", { headers: meta("img", "image/webp") }));
  const thumb = await galleryFile(request(), f.video, "thumbnail");
  expect(thumb.headers.get("location")).toBeNull();
  expect(thumb.status).toBe(200);
  expect(await thumb.text()).toBe("img");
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
  expect(f.fetch.mock.calls[1][1].headers).toEqual({ "Accept-Encoding": "identity", Range: "bytes=7-9" });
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

it("serves the birthday banner through the same publication guard without redirects", async () => {
  f.photos.mockResolvedValue([{ id: f.photo, alt: "VRChat_2026-11-22_02-48-17.447_3840x2160.png" }]);
  f.file.mockResolvedValueOnce({ type: "photo", mime: "image/png", tags: ["birthday"] });
  f.fetch.mockResolvedValueOnce(new Response("photo", { headers: meta("photo", "image/png") }));
  const result = await banner(request());
  expect(result.status).toBe(200);
  expect(result.headers.get("location")).toBeNull();
  expect(await result.text()).toBe("photo");
  f.file.mockResolvedValueOnce(undefined);
  expect((await banner(request())).status).toBe(404);
  expect(f.fetch).toHaveBeenCalledTimes(1);
});

it("allows a photo thumbnail independently of its original and rejects foreign categories", async () => {
  f.file.mockResolvedValue({ type: "photo", mime: "image/png", tags: [] });
  f.fetch.mockResolvedValueOnce(new Response("img", { headers: meta("img", "image/webp") }));
  expect(await (await galleryFile(request(), f.local, "thumbnail")).text()).toBe("img");
  expect(await (await galleryFile(request(), f.local, "original")).text()).toBe("local");
  f.file.mockResolvedValueOnce({ type: "photo", mime: "image/png", tags: ["birthday-art"] });
  expect(await (await galleryFile(request(), f.local, "original")).text()).toBe("local");
  expect(f.fetch).toHaveBeenCalledTimes(1);
});

const staticRequest = (path: string, headers?: HeadersInit, extra = "") =>
  new Request("https://undery.link/api/site-image?path=" + encodeURIComponent(path) + extra, { headers });

it("checks exact static paths, omits viewer secrets and restricts active SVG content", async () => {
  for (const [path, content, mime] of [
    ["/vrchat/assets/avatar.png", "photo", "image/png"],
    ["/_next/static/media/docker.test.svg", "photo", "image/svg+xml"],
    ["/vrchat/christmas/assets/tree.webp", "img", "image/webp"],
  ]) {
    f.fetch.mockResolvedValueOnce(new Response(content, { headers: meta(content, mime) }));
    const result = await image(staticRequest(path, { Cookie: "private", Authorization: "private" }));
    expect(result.status).toBe(200);
    expect(result.headers.get("X-Media-Source")).toBe("storage");
    expect(result.headers.get("Location")).toBeNull();
    if (mime === "image/svg+xml") expect(result.headers.get("Content-Security-Policy")).toContain("sandbox");
    expect(await result.text()).toBe(content);
    expect(f.fetch).toHaveBeenLastCalledWith(cdn + digest(path) + "/original-" + digest(content),
      expect.objectContaining({ headers: { "Accept-Encoding": "identity" }, redirect: "error" }));
  }
});

it("never fetches arbitrary paths, ambiguous inputs or invalid ranges", async () => {
  const path = "/vrchat/assets/avatar.png";
  for (const key of ["", "/vrchat/assets/other.png", "/vrchat/assets/../avatar.png", "//example.test/a.png",
    "https://example.test/image", "/api/vrchat/media", "/vrchat/assets/test.js", "/favicon.ico"]) {
    expect((await image(staticRequest(key))).status).toBe(503);
  }
  expect((await image(staticRequest(path, {}, "&path=" + path))).status).toBe(503);
  expect((await image(staticRequest(path, { Range: "bytes=5-" }))).status).toBe(416);
  expect(f.fetch).not.toHaveBeenCalled();
  f.fetch.mockRejectedValueOnce(new Error("unavailable"));
  expect((await image(staticRequest(path))).status).toBe(503);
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

it("serves concurrent birthday archives without a local copy", async () => {
  await rm(join(root, f.photo, "original"));
  f.fetch.mockImplementation(async () => new Response("photo", { headers: meta("photo", "image/png") }));
  const archives = await Promise.all([zip(f.photo), zip(f.photo)]);
  const bodies = await Promise.all(archives.map(response => response.arrayBuffer()));
  for (const body of bodies) {
    expect(Buffer.from(unzipSync(new Uint8Array(body))["생일.png"]).toString()).toBe("photo");
  }
  expect(f.fetch).toHaveBeenCalledTimes(2);
});

import { createHash, randomBytes, randomUUID } from "node:crypto";
import { chmod, mkdtemp, readFile, readdir, rm, symlink, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { Readable } from "node:stream";
import { Pool } from "pg";
import sharp from "sharp";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { PutObjectCommand } from "@aws-sdk/client-s3";
import { GalleryStore } from "@/lib/vrchat-media-store";
import { publicPilotFile, servePilotFile } from "@/lib/vrchat-media-pilot";
import { decodeRecord, uploadedId } from "@/lib/vrchat-s3-record";
import { galleryWriter, storePair } from "@/lib/vrchat-s3-write";

const mocks = vi.hoisted(() => ({ put: vi.fn(), head: vi.fn() }));
vi.mock("@aws-sdk/client-s3", () => ({
  S3Client: class { send = mocks.put; destroy() {} },
  PutObjectCommand: class { constructor(readonly input: unknown) {} },
}));

const writer = { bucket: "introduce-page-media-" + "0".repeat(12) + "-apne2",
  accessKeyId: "AKIA" + "X".repeat(16), secretAccessKey: "x".repeat(40) };
const bytes = Buffer.from("public fixture");
const sha = (data: Buffer | string) => createHash("sha256").update(data).digest("hex");
let root: string;
let file: string;
const objects = new Map<string, { data: Buffer; headers: Record<string, string> }>();

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "undery-uploader-"));
  file = join(root, ".s3-writer.json");
  await writeFile(file, JSON.stringify(writer), { mode: 0o400 });
  objects.clear();
  vi.resetAllMocks();
  vi.stubGlobal("fetch", mocks.head);
  mocks.put.mockImplementation(async ({ input }: PutObjectCommand) => {
    expect(input).toMatchObject({ IfNoneMatch: "*", ServerSideEncryption: "AES256",
      Bucket: writer.bucket, ExpectedBucketOwner: "0".repeat(12) });
    expect(input.Key).toMatch(/^vrchat\/uploads\/v1\/[a-f0-9]{64}\/(original|thumbnail)-[a-f0-9]{64}$/u);
    const data = input.Body instanceof Readable
      ? Buffer.concat(await input.Body.toArray()) : Buffer.from(input.Body as Uint8Array);
    const key = "https://media.undery.link/" + input.Key;
    if (objects.has(key)) throw { $metadata: { httpStatusCode: 412 } };
    expect(input.ContentLength).toBe(data.length);
    expect(input.Metadata?.sha256).toBe(sha(data));
    expect(input.ChecksumSHA256).toBe(Buffer.from(sha(data), "hex").toString("base64"));
    objects.set(key, { data, headers: {
      "content-type": input.ContentType!, "content-length": String(data.length), "x-amz-meta-sha256": sha(data),
    } });
    return { VersionId: "version", ChecksumSHA256: input.ChecksumSHA256, ServerSideEncryption: "AES256" };
  });
  mocks.head.mockImplementation((url: string, init: RequestInit) => {
    expect(init.redirect).toBe("error");
    const object = objects.get(url)!;
    return new Response(init.method === "HEAD" ? null : new Uint8Array(object.data), { headers: object.headers });
  });
});

afterEach(async () => {
  vi.unstubAllGlobals();
  await rm(root, { force: true, recursive: true });
});

it("rejects loose permissions, links, an unexpected bucket and a missing production writer", async () => {
  expect(await galleryWriter(root)).toEqual(writer);
  await chmod(file, 0o644);
  await expect(galleryWriter(root)).rejects.toThrow();
  await writeFile(file, JSON.stringify({ ...writer, bucket: "user-input" }));
  await chmod(file, 0o400);
  await expect(galleryWriter(root)).rejects.toThrow();
  await unlink(file);
  await symlink("other", file);
  await expect(galleryWriter(root)).rejects.toThrow();
  await unlink(file);
  vi.stubEnv("NODE_ENV", "production");
  try { await expect(galleryWriter(root)).rejects.toThrow(); }
  finally { vi.unstubAllEnvs(); }
  expect(mocks.put).not.toHaveBeenCalled();
});

it("stores a video and thumbnail, validates the CDN and retries only the immutable object pair", async () => {
  const hash = sha("request");
  const id = uploadedId(randomUUID(), hash);
  await writeFile(join(root, "original"), bytes);
  await writeFile(join(root, "thumbnail.webp"), "preview");
  const save = () => storePair(writer, root, id, hash, { mime: "video/mp4", size: bytes.length, sha256: sha(bytes) },
    new AbortController().signal);
  const fingerprint = await save();
  expect(await save()).toBe(fingerprint);
  expect(objects.size).toBe(2);
  const item = { type: "video", mime: "video/mp4", tags: [], fingerprint };
  for (const variant of ["original", "thumbnail"] as const) {
    const record = publicPilotFile(id, variant, item)!;
    const r = await servePilotFile(new Request("https://example.test"), record, null);
    expect(r?.headers.get("x-media-source")).toBe("storage");
    expect(await r?.text()).toBe(variant === "original" ? "public fixture" : "preview");
  }
  expect(() => decodeRecord(fingerprint + ":x", "video", "video/mp4")).toThrow();
  expect(() => decodeRecord(fingerprint, "video", "text/html")).toThrow();
  mocks.head.mockResolvedValueOnce(new Response(null, { status: 403 }));
  await expect(save()).rejects.toThrow();
});

const url = process.env.VRCHAT_TEST_DATABASE_URL;
describe.skipIf(!url)("S3 publication with a real database", () => {
  const schema = "vrchat_gallery_test_" + randomBytes(6).toString("hex");
  let pool: Pool;
  beforeAll(async () => {
    pool = new Pool({ connectionString: url });
    const sql = await readFile(new URL("../src/lib/vrchat-gallery-migration.sql", import.meta.url), "utf8");
    await pool.query(sql.replaceAll("vrchat_gallery", schema));
  });
  afterAll(async () => {
    await pool.query("DROP SCHEMA " + schema + " CASCADE");
    await pool.end();
  });

  it("never publishes a partial pair or leaves staging files, and survives restart and soft delete", async () => {
    const db = new GalleryStore(pool, root, schema);
    const requestId = randomUUID();
    const data = await sharp({ create: { width: 8, height: 8, channels: 3, background: "red" } }).png().toBuffer();
    const request = (alt = "test") => {
      const form = new FormData();
      form.set("file", new Blob([new Uint8Array(data)]), "original.png");
      form.set("requestId", requestId);
      form.set("alt", alt);
      return new Request("https://example.test", { method: "POST", body: form });
    };
    const send = mocks.put.getMockImplementation()!;
    mocks.put.mockImplementationOnce(send).mockRejectedValueOnce(new Error("network"));
    await expect(db.upload(request())).rejects.toThrow("network");
    expect((await db.list()).length).toBe(2);
    expect(await readdir(root)).toEqual([".s3-writer.json"]);
    const saved = await db.upload(request());
    expect(saved.created).toBe(true);
    expect(saved.item).not.toHaveProperty("fingerprint");
    expect(objects.size).toBe(2);
    expect(await readdir(root)).toEqual([".s3-writer.json"]);
    const restored = new GalleryStore(pool, root, schema);
    const row = await restored.file(saved.item.id);
    const record = publicPilotFile(saved.item.id, "original", row)!;
    expect(objects.get(record.url)?.data).toEqual(data);
    expect((await restored.upload(request())).created).toBe(false);
    await expect(restored.upload(request("other"))).rejects.toMatchObject({ status: 409 });
    await restored.removePhoto(saved.item.id);
    expect(await restored.file(saved.item.id)).toBeUndefined();
    await expect(restored.upload(request())).rejects.toMatchObject({ status: 410 });
    expect(mocks.put).toHaveBeenCalledTimes(4);
  });
});

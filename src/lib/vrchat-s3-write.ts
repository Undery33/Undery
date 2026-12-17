import { createHash } from "node:crypto";
import { constants, createReadStream } from "node:fs";
import { open, readFile } from "node:fs/promises";
import { join } from "node:path";
import { PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { encodeRecord, uploadKey, type UploadRecord, type Variant } from "./vrchat-s3-record";

type Writer = { bucket: string; accessKeyId: string; secretAccessKey: string };
const region = "ap-northeast-2";
export const productionRoot = "/var/lib/undery/vrchat-media";

// Only an explicit, owner-only host file may configure the server writer.
// Never fall back to the AWS default credential chain or a client-supplied URL.
export async function galleryWriter(root: string): Promise<Writer | undefined> {
  const file = await open(join(root, ".s3-writer.json"), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
    .catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT" && root !== productionRoot && process.env.NODE_ENV !== "production") return;
      throw error;
    });
  if (!file) return;
  try {
    const info = await file.stat();
    if (!info.isFile() || info.nlink !== 1 || info.uid !== process.getuid?.() || (info.mode & 0o777) !== 0o400 || info.size > 1024) {
      throw new Error("Unsafe gallery writer file");
    }
    const writer = JSON.parse(await file.readFile("utf8")) as Writer;
    if (typeof writer.bucket !== "string" || !/^introduce-page-media-\d{12}-apne2$/u.test(writer.bucket)
      || typeof writer.accessKeyId !== "string" || !/^AKIA[A-Z0-9]{16}$/u.test(writer.accessKeyId)
      || typeof writer.secretAccessKey !== "string" || !/^[A-Za-z0-9+/=]{40}$/u.test(writer.secretAccessKey)) {
      throw new Error("Invalid gallery writer");
    }
    return writer;
  } finally { await file.close(); }
}

export async function storePair(writer: Writer, stage: string, id: string, hash: string,
  original: UploadRecord["original"], signal: AbortSignal) {
  const thumbnail = await readFile(join(stage, "thumbnail.webp"));
  if (!thumbnail.length || thumbnail.length > 4 * 1024 * 1024) throw new Error("Invalid thumbnail size");
  const record: UploadRecord = {
    original, thumbnail: { mime: "image/webp", size: thumbnail.length, sha256: createHash("sha256").update(thumbnail).digest("hex") },
  };
  const s3 = new S3Client({
    region, endpoint: "https://s3.ap-northeast-2.amazonaws.com", maxAttempts: 1, followRegionRedirects: false,
    credentials: { accessKeyId: writer.accessKeyId, secretAccessKey: writer.secretAccessKey },
  });
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(120000)]);
  async function put(variant: Variant) {
    const asset = record[variant];
    const key = uploadKey(id, variant, asset);
    const checksum = Buffer.from(asset.sha256, "hex").toString("base64");
    const stream = variant === "original" ? createReadStream(join(stage, "original")) : undefined;
    try {
      const result = await s3.send(new PutObjectCommand({
        Bucket: writer.bucket, Key: key, Body: stream ?? thumbnail, ExpectedBucketOwner: writer.bucket.split("-")[3],
        ContentType: asset.mime, ContentLength: asset.size, IfNoneMatch: "*", ChecksumSHA256: checksum,
        CacheControl: "public, max-age=0, s-maxage=60, must-revalidate",
        ServerSideEncryption: "AES256", Metadata: { sha256: asset.sha256 },
      }), { abortSignal: deadline });
      if (!result.VersionId || result.ChecksumSHA256 !== checksum || result.ServerSideEncryption !== "AES256") {
        throw new Error("Object verification failed");
      }
    } catch (error) {
      // A previous attempt may have committed the same immutable key before
      // its connection failed. Verify it through the read-only public origin.
      if ((error as { $metadata?: { httpStatusCode?: number } })?.$metadata?.httpStatusCode !== 412) throw error;
    } finally { stream?.destroy(); }
    const response = await fetch("https://media.undery.link/" + key, {
      method: "HEAD", headers: { "Accept-Encoding": "identity" }, redirect: "error", cache: "no-store",
      signal: AbortSignal.any([deadline, AbortSignal.timeout(10000)]),
    });
    const h = response.headers;
    if (response.status !== 200 || h.has("content-encoding") || h.get("content-length") !== String(asset.size)
      || h.get("content-type") !== asset.mime || h.get("x-amz-meta-sha256") !== asset.sha256) {
      throw new Error("Gallery asset is unavailable");
    }
  }
  try {
    await put("original");
    await put("thumbnail");
    return encodeRecord(hash, record);
  } finally { s3.destroy(); }
}

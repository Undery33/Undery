import { createHash } from "node:crypto";

export type Variant = "original" | "thumbnail";
export type Asset = { mime: string; size: number; sha256: string };
export type UploadRecord = Record<Variant, Asset>;
const digest = (input: string) => createHash("sha256").update(input).digest("hex");
const checksum = /^[a-f0-9]{64}$/u;

// Use the existing private TEXT fingerprint column as a versioned record. Old
// request hashes remain valid. None of these storage fields enter the public list.
export function encodeRecord(requestHash: string, record: UploadRecord) {
  return ["s3v1", requestHash, record.original.size, record.original.sha256,
    record.thumbnail.size, record.thumbnail.sha256].join(":");
}

export function requestHash(value: string) {
  return value.startsWith("s3v1:") ? value.split(":")[1] : value;
}

export function decodeRecord(value: string | undefined, type: string, mime: string): UploadRecord | undefined {
  if (!value?.startsWith("s3v1:")) return;
  const fields = value.split(":");
  const [, hash, size, sha256, previewSize, previewHash] = fields;
  const validType = type === "photo" ? /^image\/(?:jpeg|png|webp)$/u.test(mime)
    : type === "video" && /^video\/(?:mp4|webm)$/u.test(mime);
  const bytes = (field: string, mib: number) => /^[1-9]\d{0,8}$/u.test(field) && Number(field) <= mib * 1024 * 1024;
  if (fields.length !== 6 || !validType || !checksum.test(hash) || !checksum.test(sha256)
    || !checksum.test(previewHash) || !bytes(size, type === "photo" ? 32 : 256) || !bytes(previewSize, 4)) {
    throw new Error("Invalid gallery storage metadata");
  }
  return {
    original: { mime, size: Number(size), sha256 },
    thumbnail: { mime: "image/webp", size: Number(previewSize), sha256: previewHash },
  };
}

// A retried request can finish a partial upload without overwriting an object.
// UUIDv8 keeps the public route format without publishing the request UUID.
export function uploadedId(requestId: string, hash: string) {
  const h = digest("gallery-v1:" + requestId.toLowerCase() + ":" + hash);
  const variant = ((parseInt(h[16], 16) & 3) | 8).toString(16);
  return [h.slice(0, 8), h.slice(8, 12), "8" + h.slice(13, 16),
    variant + h.slice(17, 20), h.slice(20, 32)].join("-");
}

export function uploadKey(id: string, variant: Variant, asset: Asset) {
  return "vrchat/uploads/v1/" + digest(id) + "/" + variant + "-" + asset.sha256;
}

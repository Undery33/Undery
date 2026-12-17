import { birthdayPhotos } from "@/lib/birthday-album";
import { galleryFailure, galleryFile } from "@/lib/vrchat-media-http";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const photos = await birthdayPhotos();
    const banner = photos.find(photo => photo.alt === "VRChat_2026-11-22_02-48-17.447_3840x2160.png");
    return banner
      ? galleryFile(request, banner.id, "original")
      : new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  } catch (error) { return galleryFailure(error); }
}

export const HEAD = GET;

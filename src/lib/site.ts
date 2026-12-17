export const site = {
  name: "Undery",
};

export function siteOrigin(): URL {
  const origin = new URL(process.env.SITE_URL || "http://localhost:3000");
  if (!["http:", "https:"].includes(origin.protocol) || origin.username || origin.password) {
    throw new Error("SITE_URL must be an HTTP(S) origin without credentials.");
  }
  return new URL(origin.origin);
}

export const publicSections = [
  { href: "/computer", label: "Computer", description: "개발하며 배운 내용을 Markdown으로 기록합니다.", status: "기술 기록" },
  { href: "/vrchat", label: "VRChat", description: "월드와 아바타, 함께한 순간을 담을 공간입니다.", status: "준비 중" },
  { href: "/valorant", label: "Valorant", description: "요원을 선택하고 플레이 기록을 확인하는 공간입니다.", status: "플레이 기록" },
] as const;

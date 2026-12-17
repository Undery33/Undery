import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import ValorantPage from "@/app/valorant/page";
import { agents, maps, roles } from "@/app/valorant/agents";
import { wrapIndex } from "@/app/valorant/agent-rail";

describe("Valorant play archive", () => {
  it("exposes each agent once to keyboard users and wraps both ends of the list", () => {
    const html = renderToStaticMarkup(<ValorantPage />);
    expect(new Set(agents.map((agent) => agent.id)).size).toBe(30);
    expect(maps).toHaveLength(13);
    expect(wrapIndex(-1)).toBe(agents.length - 1);
    expect(wrapIndex(agents.length)).toBe(0);
    expect(html.match(/<button\b[^>]*\bdata-agent=/g)).toHaveLength(agents.length);
    expect(html.match(/<button\b[^>]*\bdata-agent=[^>]*tabindex="0"/gi)).toHaveLength(1);
    expect(html.match(/class="neighbor" aria-hidden="true"/g)).toHaveLength(4);
    expect(html).toContain("제트 플레이 기록 보기");
  });

  it("renders an empty archive with the original filters and no example media or playback controls", () => {
    const html = renderToStaticMarkup(<ValorantPage />);
    for (const label of ["PLAY LOG", "영상", "스크린샷", "전적", "모든 맵", "모든 요원", "기록 검색"]) {
      expect(html).toContain(label);
    }
    expect(html).toContain("아직 등록된 플레이 기록이 없습니다.");
    expect(html).not.toMatch(
      /<video\b|<iframe\b|\.mp4|\.cover\.webp|data:video|play-feature|open-card|미리보기|예시/,
    );
    expect(html).not.toMatch(/(?:src|poster)="(?:https?:)?\/\//);
  });

  it("keeps only the portraits, agent icons, four role marks and hero background", () => {
    const base = "public/valorant/assets";
    const expected = [
      "Ascentsplash.webp",
      ...Object.keys(roles).map((key) => key + ".png"),
      ...agents.flatMap(({ id }) => [id + "fullPortrait.webp", id + "displayIcon.webp"]),
    ];
    expect(readdirSync(base).sort()).toEqual(expected.sort());
    const css = readFileSync("src/app/valorant/valorant.css", "utf8");
    for (const { id } of agents) expect(css).toContain(".p-" + id + " ");
    for (const file of expected) {
      const bytes = readFileSync(join(base, file));
      if (file.endsWith(".webp")) {
        expect(bytes.toString("ascii", 0, 4)).toBe("RIFF");
        expect(bytes.toString("ascii", 8, 12)).toBe("WEBP");
      } else {
        expect(bytes.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
      }
    }
    expect(readFileSync("public/valorant/font-licenses.txt", "utf8").match(/SIL OPEN FONT LICENSE/g)).toHaveLength(3);
  });
});

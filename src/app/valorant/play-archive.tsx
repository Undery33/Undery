"use client";

import Image from "next/image";
import Link from "next/link";
import { useRef, useState, useSyncExternalStore, type TouchEvent } from "react";
import { agents, roles } from "./agents";
import { AgentRail, imagePath, motion, wrapIndex } from "./agent-rail";
import { Foreground, Shards, Symbols, Wordmark } from "./artwork";
import { Icon, PlayLog } from "./filters";

const themeKey = "undery.valorant.theme";
const subscribe = (notify: () => void) => {
  window.addEventListener("storage", notify);
  return () => window.removeEventListener("storage", notify);
};
function storedTheme() {
  try {
    return window.localStorage.getItem(themeKey) === "dark";
  } catch {
    return false;
  }
}

function Footer() {
  const credits = useRef<HTMLDialogElement>(null);
  return (
    <footer>
      <div className="wrap foot">
        <a href="#main-content" className="signature" aria-label="맨 위로">
          <Icon name="v" extra="mark" />
        </a>
        <div className="credit">
          <p>VALORANT © Riot Games, Inc.</p>
          <p>이 팬 페이지는 Riot Games의 공식 사이트가 아니며 Riot Games의 후원이나 승인을 받지 않았습니다.</p>
        </div>
        <button
          type="button"
          className="text-btn"
          aria-haspopup="dialog"
          onClick={() => credits.current?.showModal()}
        >
          자료 출처
        </button>
      </div>
      <dialog
        ref={credits}
        id="credits"
        aria-labelledby="credits-title"
        onClick={(event) => {
          const box = event.currentTarget.getBoundingClientRect();
          if (
            event.target === event.currentTarget &&
            (event.clientX < box.left ||
              event.clientX > box.right ||
              event.clientY < box.top ||
              event.clientY > box.bottom)
          )
            credits.current?.close();
        }}
      >
        <div className="credit-head">
          <h2 id="credits-title">자료 출처</h2>
          <button type="button" aria-label="닫기" className="icon-btn" onClick={() => credits.current?.close()}>
            <Icon name="close" />
          </button>
        </div>
        <ul>
          <li>
            <a href="https://valorant-api.com/" target="_blank" rel="noopener noreferrer">
              요원 일러스트와 아이콘, 배경 이미지 · Valorant-API
            </a>
          </li>
          <li>
            <a href="https://www.riotgames.com/ko/press/riot-games-assets" target="_blank" rel="noopener noreferrer">
              VALORANT 로고 · Riot Games
            </a>
          </li>
          <li>
            <a
              href="https://commons.wikimedia.org/wiki/File:Valorant_logo.svg"
              target="_blank"
              rel="noopener noreferrer"
            >
              VALORANT 워드마크 · Wikimedia Commons
            </a>
          </li>
        </ul>
        <p>
          서체는 Pretendard, Barlow, Anton을 사용했습니다.{" "}
          <a href="/valorant/font-licenses.txt" target="_blank" rel="noopener noreferrer">
            서체 라이선스
          </a>
        </p>
      </dialog>
    </footer>
  );
}

export function PlayArchive() {
  const [active, select] = useState(0);
  const agent = agents[active];
  const [start, setStart] = useState({ agent: "", saved: false, version: 0 });
  const archive = useRef<HTMLElement>(null);
  const stored = useSyncExternalStore(subscribe, storedTheme, () => false);
  const [override, setTheme] = useState<boolean | null>(null);
  const dark = override ?? stored;
  const themeLabel = dark ? "라이트 모드로 변경" : "다크 모드로 변경";
  const touch = useRef<{ x: number; y: number } | null>(null);

  function changeTheme() {
    setTheme(!dark);
    try {
      localStorage.setItem(themeKey, dark ? "light" : "dark");
    } catch {
      /* Private browsing can disable storage. */
    }
  }
  function browse(name: string, saved: boolean) {
    setStart((old) => ({ agent: name, saved, version: old.version + 1 }));
    archive.current?.focus({ preventScroll: true });
    archive.current?.scrollIntoView({ behavior: motion(), block: "start" });
  }
  function touchStart(event: TouchEvent<HTMLElement>) {
    const first = event.touches[0];
    touch.current =
      event.touches.length === 1 && !(event.target as Element).closest("button,a,.roster")
        ? { x: first.clientX, y: first.clientY }
        : null;
  }
  function touchEnd(event: TouchEvent<HTMLElement>) {
    const start = touch.current;
    touch.current = null;
    if (!start || !event.changedTouches.length) return;
    const dx = event.changedTouches[0].clientX - start.x;
    const dy = event.changedTouches[0].clientY - start.y;
    if (Math.abs(dx) > 50 && Math.abs(dy) < Math.abs(dx) * 0.45)
      select((index) => wrapIndex(index + (dx > 0 ? -1 : 1)));
  }
  return (
    <div className="val-site" data-theme={dark ? "dark" : "light"}>
      <Symbols />
      <main id="main-content">
        <a href="#archive" className="jump">
          플레이 기록으로 건너뛰기
        </a>
        <section
          className="val-hero"
          data-agent={agent.id}
          aria-labelledby="title"
          onTouchStart={touchStart}
          onTouchEnd={touchEnd}
          onTouchCancel={() => {
            touch.current = null;
          }}
        >
          <div className="terrain" aria-hidden="true" />
          <div className="herowash" aria-hidden="true" />
          <div className="wrap scene">
            <div className="visual" aria-hidden="true">
              <Shards />
              <div className="artwork enter" key={agent.id}>
                <Image
                  unoptimized
                  className={"portrait p-" + agent.id}
                  src={imagePath(agent.id + "fullPortrait.webp")}
                  alt=""
                  fetchPriority="high"
                  loading="eager"
                  width={active < 3 ? 2048 : 1830}
                  height={active < 3 ? 1860 : 1662}
                  draggable={false}
                />
              </div>
              <Foreground />
            </div>
            <div className="surface-grain" aria-hidden="true" />
            <div className="guides" aria-hidden="true">
              <i />
              <i />
              <i />
              <i />
            </div>
            <div className="hud">
              <Link href="/" className="home" aria-label="홈으로 이동">
                <Icon name="v" extra="mark" />
              </Link>
              <div className="tools">
                <button
                  type="button"
                  id="saved"
                  className="icon-btn"
                  title="저장한 기록 보기"
                  aria-label="저장한 기록 보기"
                  aria-pressed={start.saved}
                  onClick={() => browse("", !start.saved)}
                >
                  <Icon name="bookmark" />
                </button>
                <i className="divider" />
                <button
                  type="button"
                  id="theme"
                  className="icon-btn"
                  aria-label={themeLabel}
                  title={themeLabel}
                  onClick={changeTheme}
                >
                  <Icon name={dark ? "sun" : "moon"} />
                </button>
              </div>
            </div>
            <div className="intro">
              <p className="overline">
                <span className="slashes" aria-hidden="true" />
                PLAY ARCHIVE
              </p>
              <Wordmark />
              <button
                type="button"
                className="cta"
                aria-label={agent.name + " 플레이 기록 보기"}
                onClick={() => browse(agent.name, false)}
              >
                <span>
                  <Icon name="grid" />
                  플레이 기록 보기
                </span>
              </button>
            </div>
            <AgentRail active={active} select={select} />
            <div className="agent-id" aria-hidden="true">
              <Image unoptimized src={imagePath(agent.role + ".png")} alt="" width={28} height={28} />
              <span>{agent.label}</span>
            </div>
            <div className="sr" aria-live="polite">
              {agent.name} · {roles[agent.role]} 선택됨
            </div>
          </div>
          <div className="seam" aria-hidden="true" />
        </section>
        <section ref={archive} tabIndex={-1} id="archive" className="archive" aria-labelledby="archive-title">
          <div className="wrap">
            <PlayLog
              key={start.version}
              initialAgent={start.agent}
              saved={start.saved}
              clearSaved={() => setStart((prev) => ({ ...prev, saved: false }))}
            />
          </div>
        </section>
      </main>
      <Footer />
    </div>
  );
}

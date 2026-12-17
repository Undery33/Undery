"use client";

import Image from "next/image";
import { useCallback, useLayoutEffect, useRef, type KeyboardEvent } from "react";
import { agents, roles } from "./agents";

export const imagePath = (file: string) => "/valorant/assets/" + file;
export const wrapIndex = (value: number) => (value + agents.length) % agents.length;
export const motion = () => (window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth");

type RailProps = { active: number; select: (index: number) => void };

export function AgentRail({ active, select }: RailProps) {
  const rail = useRef<HTMLDivElement>(null);
  const cursor = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);

  const paintTrack = useCallback(() => {
    const list = rail.current;
    const bar = cursor.current;
    if (!list || !bar) return;
    const height = list.clientHeight;
    const thumb = Math.max(22, (height * 5) / agents.length);
    const distance = list.scrollHeight - height;
    const progress = distance > 0 ? Math.max(0, Math.min(1, list.scrollTop / distance)) : 0;
    bar.style.height = thumb + "px";
    bar.style.transform = "translateY(" + (height - thumb) * progress + "px)";
  }, []);

  const center = useCallback((index: number, instant = false) => {
    const list = rail.current;
    const button = list?.querySelectorAll("button")[index];
    if (!list || !button) return;
    const viewport = list.getBoundingClientRect();
    const item = button.getBoundingClientRect();
    const delta = (item.top + item.bottom - viewport.top - viewport.bottom) / 2;
    // Center the icon inside its own rail. Cycling across the ends should not scroll the page.
    list.scrollTo({
      top: list.scrollTop + delta,
      behavior: instant || Math.abs(delta) >= list.clientHeight * 1.5 ? "instant" : motion(),
    });
  }, []);

  useLayoutEffect(() => {
    const list = rail.current;
    if (!list) return;
    const resize = () => {
      const index = Array.from(list.querySelectorAll("button")).findIndex(
        (button) => button.getAttribute("aria-pressed") === "true",
      );
      if (index !== -1) center(index, true);
      paintTrack();
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(list);
    return () => observer.disconnect();
  }, [center, paintTrack]);

  useLayoutEffect(() => {
    center(active);
  }, [active, center]);

  function choose(index: number) {
    if (index === active) center(index);
    else select(index);
  }

  function keyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const step: Record<string, number> = {
      ArrowUp: -1,
      ArrowLeft: -1,
      ArrowDown: 1,
      ArrowRight: 1,
      PageUp: -5,
      PageDown: 5,
    };
    const { key } = event;
    if (!Object.hasOwn(step, key) && key !== "Home" && key !== "End") return;
    event.preventDefault();
    const next = key === "Home" ? 0 : key === "End" ? agents.length - 1 : wrapIndex(index + step[key]);
    rail.current?.querySelectorAll("button")[next]?.focus({ preventScroll: true });
    choose(next);
  }

  function portrait(index: number) {
    return (
      <span>
        <Image
          unoptimized
          alt=""
          draggable={false}
          width={128}
          height={128}
          src={imagePath(agents[index].id + "displayIcon.webp")}
        />
      </span>
    );
  }

  // Two visible neighbours at each edge keep the first and last buttons centered.
  // They mirror the real buttons but do not add duplicate keyboard stops.
  function neighbor(position: number) {
    const index = wrapIndex(position);
    return (
      <div key={position} className="neighbor" aria-hidden="true" onClick={() => choose(index)}>
        {portrait(index)}
      </div>
    );
  }

  return (
    <div className="picker-rail">
      <div
        className="roster"
        ref={rail}
        role="group"
        aria-label="요원 선택"
        aria-describedby="roster-instructions"
        onScroll={paintTrack}
        onClick={(event) => {
          if (event.target !== event.currentTarget || !track.current) return;
          const rect = track.current.getBoundingClientRect();
          if (event.clientX < rect.left) return;
          const list = event.currentTarget;
          list.scrollTo({
            top: ((event.clientY - rect.top) / rect.height) * list.scrollHeight - list.clientHeight / 2,
            behavior: motion(),
          });
        }}
      >
        {[-2, -1].map(neighbor)}
        {agents.map(({ id, name, role }, index) => (
          <button
            type="button"
            key={id}
            data-agent={id}
            title={name + " · " + roles[role]}
            aria-label={name}
            aria-pressed={active === index}
            tabIndex={active === index ? 0 : -1}
            onClick={() => choose(index)}
            onKeyDown={(event) => keyDown(event, index)}
          >
            {portrait(index)}
          </button>
        ))}
        {[agents.length, agents.length + 1].map(neighbor)}
      </div>
      <div ref={track} className="rail-track" aria-hidden="true">
        <div className="rail-cursor" ref={cursor} />
      </div>
      <span className="sr" id="roster-instructions">
        목록을 위아래로 스크롤하거나 방향키로 요원을 선택하세요.
      </span>
    </div>
  );
}

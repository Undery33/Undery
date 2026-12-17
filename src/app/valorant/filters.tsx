"use client";

import Image from "next/image";
import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import { agents, maps } from "./agents";
import { imagePath } from "./agent-rail";

export function Icon({ name, extra = "" }: { name: string; extra?: string }) {
  return (
    <svg aria-hidden="true" focusable="false" className={"icon " + extra}>
      <use href={"#" + name} />
    </svg>
  );
}

type PickerProps = {
  type: "map" | "agent";
  value: string;
  select: (value: string) => void;
};

const names = agents.map(({ name, id }) => ({ name, id })).sort((a, b) => a.name.localeCompare(b.name, "ko"));
const locations = maps.map((name) => ({ name, id: "" }));

function Picker({ type, value, select }: PickerProps) {
  const label = type === "agent" ? "요원" : "맵";
  const entries = type === "agent" ? names : locations;
  const [open, setOpen] = useState(false);
  const [above, setAbove] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  function close() {
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
  }
  function chooseOption(event: MouseEvent<HTMLButtonElement>) {
    select(event.currentTarget.value);
    close();
  }
  function toggle() {
    const rect = trigger.current?.getBoundingClientRect();
    if (rect)
      setAbove(
        window.innerHeight - rect.bottom < Math.min(355, window.innerHeight * 0.45) &&
          rect.top > window.innerHeight - rect.bottom,
      );
    setOpen(!open);
  }
  useEffect(() => {
    if (open) list.current?.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus({ preventScroll: true });
  }, [open]);
  function keyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (!open) return;
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      close();
      return;
    }
    if (!["Home", "End", "ArrowUp", "ArrowDown"].includes(e.key)) return;
    const items = Array.from(list.current?.querySelectorAll("button") ?? []);
    if (!items.length) return;
    e.preventDefault();
    const current = items.findIndex((button) => button === document.activeElement);
    const pos =
      e.key === "Home"
        ? 0
        : e.key === "End"
          ? items.length - 1
          : (current + (e.key === "ArrowUp" ? -1 : 1) + items.length) % items.length;
    items[pos].focus({ preventScroll: true });
    const el = list.current;
    if (!el) return;
    const target = items[pos];
    if (target.offsetTop < el.scrollTop) el.scrollTop = target.offsetTop;
    else if (target.offsetTop + target.offsetHeight > el.scrollTop + el.clientHeight)
      el.scrollTop = target.offsetTop + target.offsetHeight - el.clientHeight;
  }
  return (
    <div
      className="map-filter"
      onKeyDown={keyDown}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
    >
      <button
        type="button"
        id={type + "-button"}
        className={value ? "filtered" : ""}
        ref={trigger}
        aria-expanded={open}
        aria-controls={type + "-list"}
        onClick={toggle}
        onKeyDown={(event) => {
          if (!open && ["ArrowDown", "ArrowUp"].includes(event.key)) {
            event.preventDefault();
            toggle();
          }
        }}
      >
        <Icon name={type === "map" ? "filter" : "agent"} />
        <span>{value || "모든 " + label}</span>
        <Icon name="down" extra="caret" />
      </button>
      <div
        ref={list}
        id={type + "-list"}
        className={above ? "maps above" : "maps"}
        role="group"
        aria-label={label + " 선택 필터"}
        hidden={!open}
      >
        {open &&
          [{ id: "", name: "" }, ...entries].map(({ name, id }) => (
            <button
              key={name}
              type="button"
              aria-pressed={value === name}
              value={name}
              onMouseDown={(event) => event.preventDefault()}
              onClick={chooseOption}
            >
              {id && <Image unoptimized src={imagePath(id + "displayIcon.webp")} width={30} height={30} alt="" />}
              {name || "모든 " + label}
            </button>
          ))}
      </div>
    </div>
  );
}

const kinds = [
  { id: "all", label: "전체", icon: "grid" },
  { id: "video", label: "영상", icon: "video" },
  { id: "image", label: "스크린샷", icon: "image" },
  { id: "stats", label: "전적", icon: "stats" },
] as const;
type Category = (typeof kinds)[number]["id"];

export function PlayLog({
  initialAgent,
  saved,
  clearSaved,
}: {
  initialAgent: string;
  saved: boolean;
  clearSaved: () => void;
}) {
  const [category, change] = useState<Category>("all");
  const [map, setMap] = useState("");
  const [agent, setAgent] = useState(initialAgent);
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const searchButton = useRef<HTMLButtonElement>(null);
  const allButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (search) input.current?.focus();
  }, [search]);
  function closeSearch() {
    setSearch(false);
    setQuery("");
    searchButton.current?.focus();
  }
  function reset() {
    clearSaved();
    change("all");
    setSearch(false);
    setMap("");
    setAgent("");
    setQuery("");
    allButton.current?.focus({ preventScroll: true });
  }
  const summary = [map, agent, query.trim()].filter(Boolean).join(" · ");
  const selected = kinds.find((k) => k.id === category)!;
  const empty =
    category === "video"
      ? "등록된 영상이 없습니다."
      : category === "image"
        ? "등록된 스크린샷이 없습니다."
        : "아직 등록된 플레이 기록이 없습니다.";
  return (
    <>
      <div className="archive-bar">
        <h2 id="archive-title" lang="en">
          PLAY LOG
          <span className="slash-mark" aria-hidden="true" />
        </h2>
        <div className="filters" role="group" aria-label="기록 유형">
          {kinds.map(({ id, icon, label }) => (
            <button
              type="button"
              key={id}
              ref={id === "all" ? allButton : undefined}
              data-kind={id}
              aria-pressed={category === id}
              onClick={() => change(id)}
            >
              <Icon name={icon} />
              {label}
            </button>
          ))}
        </div>
        <div className="options">
          <Picker type="map" value={map} select={setMap} />
          <Picker type="agent" value={agent} select={setAgent} />
          <button
            ref={searchButton}
            type="button"
            className="icon-btn"
            id="search-button"
            title="기록 검색"
            aria-label="기록 검색"
            aria-expanded={search}
            aria-controls="search-panel"
            onClick={() => (search ? closeSearch() : setSearch(true))}
          >
            <Icon name="search" />
          </button>
        </div>
      </div>
      <div className="search-panel" id="search-panel" hidden={!search}>
        <Icon name="search" />
        <input
          ref={input}
          id="query"
          type="search"
          placeholder="제목, 요원 또는 맵 검색"
          aria-label="기록 검색어"
          maxLength={80}
          autoComplete="off"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.preventDefault();
              closeSearch();
            }
          }}
        />
        <button type="button" className="icon-btn" aria-label="검색 닫기" onClick={closeSearch}>
          <Icon name="close" />
        </button>
      </div>
      {saved && (
        <div className="saved-strip">
          <Icon name="bookmark" />
          <b>저장한 기록</b>
          <button type="button" onClick={reset}>
            전체 기록 보기
          </button>
        </div>
      )}
      {category === "stats" ? (
        <section id="stats-panel" aria-labelledby="stats-title" aria-live="polite">
          <Icon name="stats" />
          <h3 id="stats-title">전적 준비 중</h3>
          <p>경기 기록이 추가되면 이곳에서 확인할 수 있습니다.</p>
        </section>
      ) : (
        <div id="empty" role="status" aria-live="polite">
          <Icon name={saved ? "bookmark" : summary ? "search" : selected.icon} />
          <h3>{saved ? "아직 저장한 기록이 없습니다." : summary ? "조건에 맞는 플레이 기록이 없습니다." : empty}</h3>
          {summary && <p>{summary}</p>}
          {!saved && (summary || category !== "all") && (
            <button type="button" className="outline" onClick={reset}>
              전체 기록 보기
            </button>
          )}
        </div>
      )}
    </>
  );
}

"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import styles from "./admin.module.css";

type Props = { id: string; revision: number; initial: string | null; csrfToken: string };
export function Answer({ id, revision, initial, csrfToken }: Props) {
  const router = useRouter();
  const [draft, setDraft] = useState(initial ?? "");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [pending, refresh] = useTransition();
  const busy = saving || pending;
  async function change(action: "answer" | "unanswer" | "hide") {
    if (busy) return;
    if (action === "hide" && !window.confirm("이 질문과 답변을 트리에서 내릴까요?")) return;
    if (action === "unanswer" && !window.confirm("답변을 지우고 답변 대기 상태로 바꿀까요?")) return;
    setSaving(true);
    setError("");
    try {
      const res = await fetch("/api/christmas/admin", {
        method: "POST", credentials: "same-origin", redirect: "error",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken },
        body: JSON.stringify({ id, revision, action, answer: action === "answer" ? draft.trim() : undefined }),
      });
      const result = await res.json();
      if (!res.ok || !result.ok) {
        setError(result.message || "저장하지 못했습니다. 다시 시도해 주세요.");
        return;
      }
      refresh(() => router.refresh());
    } catch { setError("서버 응답을 확인할 수 없습니다. 입력한 답변은 유지됩니다."); }
    finally { setSaving(false); }
  }

  return <form onSubmit={event => {event.preventDefault(); void change("answer");}}>
    <label htmlFor={"answer-" + id}>공개 답변 <small>{draft.length} / 1000</small></label>
    <textarea id={"answer-" + id} rows={3} value={draft} disabled={busy} maxLength={1000}
      placeholder="트리에 공개할 답변을 작성하세요." onChange={event => setDraft(event.target.value)} />
    {error && <p role="alert">{error}</p>}
    <div className={styles.actions}>
      <button type="button" disabled={busy} onClick={()=>void change("hide")}>질문 내리기</button>
      {initial && <button type="button" disabled={busy} onClick={()=>void change("unanswer")}>답변 삭제</button>}
      <button type="submit" disabled={busy || !draft.trim() || draft.trim() === initial}>
        {busy ? "처리 중…" : initial ? "답변 수정" : "답변 등록"}
      </button>
    </div>
  </form>;
}

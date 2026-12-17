import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import { AdminLoginButton, AdminLogoutButton } from "@/app/admin/messages/auth-buttons";
import { authConfigEnabled, getAdminSession } from "@/lib/admin-auth";
import { christmasStore, type Feed } from "@/lib/christmas-store";
import { Answer } from "./answer";
import styles from "./admin.module.css";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const metadata: Metadata = {
  title: "크리스마스 답변 관리", robots: { index: false, follow: false }, referrer: "no-referrer",
};

const dateFormat = new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", dateStyle: "medium", timeStyle: "short" });
const pageUrl = (view: string, page: number) => `/christmas/admin?view=${view}&page=${page}`;

export default async function ChristmasAdmin({searchParams}: {
  searchParams: Promise<{ view?: string; page?: string; error?: string }>;
}) {
  const query = await searchParams;
  const view = query.view === "answered" || query.view === "all" ? query.view : "waiting";
  const page = typeof query.page === "string" && /^\d{1,8}$/u.test(query.page) ? Number(query.page) : 0;
  let session = null;
  let data: Feed | null = null;
  let unavailable = false;
  try {
    session = await getAdminSession(new Headers(await headers()));
    if (session) data = await christmasStore().list({view,page},null);
  } catch { unavailable = true; }

  return <main id="main-content" className={styles.page}>
    <div className={styles.wrap}>
      <header><a href="/vrchat/christmas" className={styles.brand} aria-label="크리스마스 트리로 돌아가기" />
        {session && <AdminLogoutButton section="christmas" csrfToken={session.csrfToken} />}
      </header>
      <section className={styles.heading}>
        <h1>크리스마스 답변 관리</h1>
        <a href="/vrchat/christmas">트리 보기 ↗</a>
      </section>
      {unavailable ? <div role="alert" className={styles.card}>메시지 서비스에 연결할 수 없습니다. 잠시 후 다시 시도해 주세요.</div>
        : !session ? <section className={styles.card}>
          <h2>관리자 로그인</h2>
          <p>언더리의 GitHub 관리자 계정으로 로그인하면 트리에 달린 질문에 답변할 수 있습니다.</p>
          {query.error && <p role="alert">로그인에 실패했습니다. 관리자 계정을 확인한 뒤 다시 시도해 주세요.</p>}
          {authConfigEnabled() ? <AdminLoginButton section="christmas" /> : <p>현재 관리자 로그인을 사용할 수 없습니다.</p>}
        </section> : data && <>
          <nav aria-label="질문 필터" className={styles.tabs}>
            {([["waiting","답변 대기",data.total-data.answered],["answered","답변 완료",data.answered],["all","전체",data.total]] as const)
              .map(([key,label,count]) => <Link key={key} aria-current={view === key ? "page" : undefined} href={pageUrl(key,0)} prefetch={false}>{label} {count}</Link>)}
          </nav>
          <div className={styles.tools}><span>최신 질문순</span><a href={pageUrl(view,data.page)}>새로고침</a></div>
          {!data.entries.length && <p className={styles.card}>이 목록에 표시할 질문이 없습니다.</p>}
          {data.entries.map(entry => <article className={styles.card} key={entry.id + "-" + entry.revision}>
            <div className={styles.byline}><strong>{entry.author || "익명"}</strong>
              <time dateTime={entry.created.toISOString()}>{dateFormat.format(entry.created)}</time>
              <span>{entry.answer ? "답변 완료" : "대기 중"}</span></div>
            <h2 className={styles.question}>{entry.text}</h2>
            <Answer id={entry.id} revision={entry.revision} initial={entry.answer} csrfToken={session.csrfToken}/>
          </article>)}
          {data.pages > 1 && <nav aria-label="질문 페이지" className={styles.pager}>
            {data.page > 0 && <Link href={pageUrl(view,data.page-1)} prefetch={false}>← 이전</Link>}
            <span>{data.page+1} / {data.pages}</span>
            {data.page+1 < data.pages && <Link href={pageUrl(view,data.page+1)} prefetch={false}>다음 →</Link>}
          </nav>}
        </>}
    </div>
  </main>;
}

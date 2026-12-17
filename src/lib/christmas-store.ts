import { createHash } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { getBirthdayMemoPool } from "./birthday-memo-store";
import { MemoError } from "./birthday-memo-validation";
import type { AdminChange, Query, QuestionChange } from "./christmas-input";

const pageSize = 11;
const conflict = () => new MemoError("conflict", 409, "다른 곳에서 변경되었거나 수정할 수 없는 글입니다. 다시 불러와 주세요.");

export type Entry = {
  id: string; revision: number; author: string; text: string; ornament: number;
  created: Date; answer: string | null; answeredAt: Date | null; mine: boolean;
};
export type Feed = {
  page: number; pages: number; total: number; answered: number; mine: number; entries: Entry[];
};

export class ChristmasStore {
  constructor(private readonly pool: Pool, private readonly schema = "christmas") {
    if (!/^christmas(?:_test_[a-f0-9]{12})?$/u.test(schema)) throw new Error("Invalid schema");
  }

  private async transaction<T>(readOnly: boolean, work: (db: PoolClient) => Promise<T>) {
    const db = await this.pool.connect();
    try {
      await db.query(readOnly ? "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY" : "BEGIN");
      const result = await work(db);
      await db.query("COMMIT");
      return result;
    } catch (error) {
      await db.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally { db.release(); }
  }

  // The counters and rows must describe the same snapshot even during a concurrent insert.
  async list({ view, page: requested }: Query, owner: string | null): Promise<Feed> {
    return this.transaction(true, async db => {
      const table = this.schema + ".questions";
      const counts = await db.query<{total:number; answered:number; mine:number}>(`
        SELECT count(*)::int AS total, count(answer)::int AS answered,
               count(*) FILTER (WHERE owner_key=$1)::int AS mine
        FROM ${table} WHERE removed_at IS NULL`, [owner]);
      const { total, answered, mine } = counts.rows[0];
      const [condition, count] = {
        tree: ["", total], all: ["", total], answered: ["AND answer IS NOT NULL", answered],
        waiting: ["AND answer IS NULL", total - answered], mine: ["AND owner_key=$1", mine],
      }[view] as [string, number];
      const pages = Math.max(1, Math.ceil(count / pageSize));
      const page = Math.min(requested ?? pages - 1, pages - 1);
      const entries = await db.query<Entry>(`
        SELECT id::text AS id, author, question AS text, ornament, created_at AS created,
               answer, answered_at AS "answeredAt", revision, coalesce(owner_key=$1, false) AS mine
        FROM ${table} q WHERE removed_at IS NULL ${condition}
        ORDER BY q.id ${view === "tree" ? "ASC" : "DESC"} LIMIT $2 OFFSET $3`,
        [owner, pageSize, page * pageSize]);
      return { page, pages, total, answered, mine, entries: entries.rows };
    });
  }

  async limit(address: string) {
    // Reject repeat offenders before spending the shared quota.
    for (const [name, max] of [["client:" + address, 10], ["global", 60]] as const) {
      const key = createHash("sha256").update("christmas:" + name).digest("hex");
      const result = await this.pool.query<{hits:number}>(`
        INSERT INTO ${this.schema}.rate_limits AS r (bucket,minute,hits)
        VALUES ($1,date_trunc('minute',now()),1)
        ON CONFLICT (bucket,minute) DO UPDATE SET hits=LEAST(r.hits+1,$2+1)
        RETURNING hits`, [key,max]);
      if (result.rows[0].hits > max) throw new MemoError("rate_limited", 429, "요청이 많습니다. 1분 후 다시 시도해 주세요.");
    }
    await this.pool.query(`DELETE FROM ${this.schema}.rate_limits WHERE minute < now() - interval '1 day'`);
  }

  async change(input: QuestionChange, owner: string) {
    return this.transaction(false, async db => {
      const table = this.schema + ".questions";
      // Serialize changes that can move an ornament to a different page, through COMMIT.
      await db.query("SELECT pg_advisory_xact_lock(hashtext($1), 25)", [this.schema]);
      let id: string;
      if (input.action === "create") {
        const { requestId, author, text, ornament } = input;
        const prior = await db.query<{id:string; matches:boolean}>(`
          SELECT id, removed_at IS NULL AND author=$3 AND question=$4 AND ornament=$5 AS matches
          FROM ${table} WHERE owner_key=$1 AND request_id=$2`, [owner,requestId,author,text,ornament]);
        if (prior.rows.length) {
          if (!prior.rows[0].matches) throw conflict();
          id = prior.rows[0].id;
        } else {
          const inserted = await db.query<{id:string}>(`
            INSERT INTO ${table}(owner_key,request_id,author,question,ornament)
            VALUES ($1,$2,$3,$4,$5) RETURNING id`, [owner,requestId,author,text,ornament]);
          id = inserted.rows[0].id;
        }
      } else {
        id = input.id;
        const where = "WHERE id=$1 AND revision=$2 AND owner_key=$3 AND removed_at IS NULL";
        const args = [id, input.revision, owner];
        const changed = input.action === "edit"
          ? await db.query(`UPDATE ${table} SET author=$4,question=$5,ornament=$6,revision=revision+1
              ${where} AND answer IS NULL`, [...args,input.author,input.text,input.ornament])
          : await db.query(`UPDATE ${table} SET removed_at=now(),revision=revision+1 ${where}`, args);
        if (!changed.rowCount) throw conflict();
      }
      const position = await db.query<{page:number}>(`SELECT (count(*) / $2)::int AS page
        FROM ${table} WHERE id < $1 AND removed_at IS NULL`, [id,pageSize]);
      return { id, page: position.rows[0].page };
    });
  }

  async moderate(input: AdminChange) {
    const { action, answer, id, revision } = input;
    const table = this.schema + ".questions";
    return this.transaction(false, async db => {
      if (action === "hide") await db.query("SELECT pg_advisory_xact_lock(hashtext($1), 25)", [this.schema]);
      const result = action === "hide"
        ? await db.query(`UPDATE ${table} SET removed_at=now(),revision=revision+1
            WHERE id=$1 AND revision=$2 AND removed_at IS NULL`, [id,revision])
        : await db.query(`UPDATE ${table} SET answer=$3,answered_at=CASE WHEN $3::text IS NULL THEN NULL ELSE now() END,
            revision=revision+1 WHERE id=$1 AND revision=$2 AND removed_at IS NULL`, [id,revision,answer]);
      if (!result.rowCount) throw conflict();
    });
  }
}

export function christmasStore() {
  if (process.env.BIRTHDAY_MEMO_ENABLED === "false") throw new MemoError("unavailable", 503, "메시지 서비스를 점검 중입니다.");
  return new ChristmasStore(getBirthdayMemoPool());
}

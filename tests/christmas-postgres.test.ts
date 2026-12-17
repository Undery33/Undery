import { randomBytes, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ChristmasStore } from "@/lib/christmas-store";

const url = process.env.CHRISTMAS_TEST_DATABASE_URL;
const schema = "christmas_test_" + randomBytes(6).toString("hex");
const owner = randomBytes(32).toString("hex");
const other = randomBytes(32).toString("hex");
const create = (text: string) => ({ action: "create" as const, requestId: randomUUID(), author: "겨울", text, ornament: 4 });

describe.skipIf(!url)("Christmas on PostgreSQL", () => {
  let pool: Pool;
  let store: ChristmasStore;
  let initialized = false;
  beforeAll(async () => {
    pool = new Pool({ connectionString: url, max: 5, connectionTimeoutMillis: 5000 });
    const sql = await readFile(new URL("../src/lib/christmas-migration.sql", import.meta.url), "utf8");
    await pool.query(sql.replaceAll("christmas",schema));
    initialized = true;
    await pool.query(sql.replaceAll("christmas",schema));
    store = new ChristmasStore(pool,schema);
  });

  afterAll(async () => {
    try {
      if (initialized && /^christmas_test_[0-9a-f]{12}$/u.test(schema)) await pool.query(`DROP SCHEMA ${schema} CASCADE`);
    } finally { await pool.end(); }
  });

  it("deduplicates retries, orders concurrent inserts, pages and checks ownership and revisions", async () => {
    expect(await store.list({ view: "tree", page: null }, owner)).toMatchObject({ page: 0, total: 0, pages: 1 });
    const question = create("첫눈 🎄 ' <b>질문</b>");
    const [first, second] = await Promise.all([store.change(question, owner), store.change(question, owner)]);
    expect(first).toEqual(second);
    await expect(store.change({...question, text: "다른 글"},owner)).rejects.toMatchObject({ status: 409 });
    const { id } = first;
    await expect(store.change({action: "delete", id, revision: 1},other)).rejects.toMatchObject({status:409});
    await store.change({action:"edit",id,revision:1,author:"",text:"수정한 질문 🎄",ornament:8},owner);
    await expect(store.moderate({action:"answer",id,revision:1,answer:"오래된 창"})).rejects.toMatchObject({status:409});
    await store.moderate({action:"answer",id,revision:2,answer:"메리 크리스마스!"});
    const list = await store.list({view:"answered",page:0},other);
    expect(list.entries[0]).toMatchObject({text:"수정한 질문 🎄",answer:"메리 크리스마스!",mine:false,revision:3});
    expect(JSON.stringify(list)).not.toContain(owner);
    await expect(store.change({action:"edit",id,revision:3,author:"",text:"답변 후",ornament:1},owner)).rejects.toMatchObject({status:409});
    await Promise.all(Array.from({length:22},(_,i)=>store.change(create("질문 "+i),other)));
    const pages = await Promise.all([0,1,null].map(page=>store.list({view:"tree",page},owner)));
    expect(pages.map(p=>p.entries.length)).toEqual([11,11,1]);
    expect(new Set(pages.flatMap(p=>p.entries.map(e=>e.id))).size).toBe(23);
    expect(pages[2]).toMatchObject({page:2,total:23,pages:3,mine:1,answered:1});
    expect((await store.list({view:"mine",page:0},owner)).entries.map(e=>e.id)).toEqual([id]);
    await store.moderate({action:"unanswer",id,revision:3,answer:null});
    await store.change({action:"delete",id,revision:4},owner);
    await expect(store.change(question,owner)).rejects.toMatchObject({status:409});
    await store.moderate({action:"hide",id:pages[2].entries[0].id,revision:1,answer:null});
    expect(await store.list({view:"waiting",page:15},null)).toMatchObject({total:21,answered:0,page:1,pages:2});
    const fresh = new Pool({connectionString:url,max:1});
    try {
      expect((await new ChristmasStore(fresh,schema).list({view:"all",page:0},null)).total).toBe(21);
    } finally { await fresh.end(); }
  }, 20000);

  it("throttles one client without blocking a second one", async () => {
    await Promise.all(Array.from({length:10},()=>store.limit("test-address")));
    await expect(store.limit("test-address")).rejects.toMatchObject({status:429});
    await store.limit("another-address");
  });
});

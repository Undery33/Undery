import { hasMemoText, MemoError } from "./birthday-memo-validation";

export type View = "tree" | "all" | "answered" | "mine" | "waiting";
export type Query = { view: View; page: number | null };
type Target = { id: string; revision: number };
type Message = { author: string; text: string; ornament: number };
export type QuestionChange =
  | ({ action: "create"; requestId: string } & Message)
  | ({ action: "edit" } & Message & Target)
  | ({ action: "delete" } & Target);
export type AdminChange = { action: "answer" | "unanswer" | "hide"; answer: string | null } & Target;

function invalid(): never {
  throw new MemoError("invalid_input", 400, "입력 내용과 글자 수를 확인해 주세요.");
}

export function parseQuery(url: string, admin = false): Query {
  const params = new URL(url).searchParams;
  const view = params.get("view") ?? (admin ? "waiting" : "tree");
  const page = params.get("page");
  if (Array.from(params.keys()).some(k => !["page","view"].includes(k) || params.getAll(k).length !== 1)) invalid();
  if (!(admin ? ["waiting", "answered", "all"] : ["tree", "all", "answered", "mine"]).includes(view)) invalid();
  if (page !== null && !/^(0|[1-9]\d{0,7})$/u.test(page)) invalid();
  return { view: view as View, page: page === null && view === "tree" ? null : Number(page ?? "0") };
}

function clean(input: unknown, max: number, optional = false): string {
  if (typeof input !== "string" || !input.isWellFormed() ||
      /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(input)) invalid();
  const value = input.replace(/\r\n?/gu, "\n").trim();
  if (value.length > max || (optional && /[\n\t]/u.test(value))) invalid();
  if (!hasMemoText(value)) return optional ? "" : invalid();
  return value;
}

function record(value: unknown): Record<string,unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) invalid();
  return value as Record<string,unknown>;
}

function only(obj: Record<string,unknown>, names: string[]) {
  if (Object.keys(obj).some(key => !names.includes(key))) invalid();
}

function target({ id, revision }: Record<string, unknown>): Target {
  if (typeof id !== "string" || !/^[1-9]\d{0,18}$/u.test(id) || BigInt(id) > 9223372036854775807n ||
      typeof revision !== "number" || !Number.isSafeInteger(revision) || revision < 1 || revision > 2147483647) invalid();
  return { id, revision };
}

export function parseQuestion(input: unknown): QuestionChange {
  const obj = record(input);
  const { action, requestId, ornament } = obj;
  if (action === "delete") {
    only(obj, ["id", "action", "revision"]);
    return { action, ...target(obj) };
  }
  if (typeof ornament !== "number" || !Number.isInteger(ornament) || ornament < 0 || ornament > 8) invalid();
  const fields = ["action", "author", "text", "ornament"];
  const msg = { author: clean(obj.author ?? "", 12, true), text: clean(obj.text, 200), ornament };
  if (action === "create") {
    only(obj, [...fields, "requestId"]);
    if (typeof requestId !== "string" || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/iu.test(requestId)) invalid();
    return { action, requestId, ...msg };
  }
  if (action !== "edit") invalid();
  only(obj, [...fields, "id", "revision"]);
  return { action, ...target(obj), ...msg };
}

export function parseAdminChange(input: unknown): AdminChange {
  const obj = record(input);
  const { action } = obj;
  if (action !== "answer" && action !== "unanswer" && action !== "hide") invalid();
  only(obj, ["id", "action", "revision", ...(action === "answer" ? ["answer"] : [])]);
  return { action, ...target(obj), answer: action === "answer" ? clean(obj.answer, 1000) : null };
}

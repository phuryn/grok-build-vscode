import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, expect, it } from "vitest";
import { parseChatSecretAction, parseSecretAsk, secretOutcomePrompt } from "../src/chat-secret-request";
import { presentChatMentions } from "../src/chat-mentions";
import { saveChatSecret, secretEnvFiles } from "../src/env-file";

const { scan } = require("../media/chat-secret-formats.js") as {
  scan: (source: string) => { name: string; mask: string; value: string; start: number; end: number }[];
};
const mixed = (length: number) => "K7nP4f9RvSaW2q".repeat(Math.ceil(length / 14)).slice(0, length);
const hex = (length: number) => "83ea0b62c7f1".repeat(Math.ceil(length / 12)).slice(0, length);
const key = (prefix: string, value: string) => prefix + value;
const jwt = (role: string) => [{ alg: "HS256", typ: "JWT" }, { iss: "supabase", role }]
  .map(part => Buffer.from(JSON.stringify(part)).toString("base64url")).concat(mixed(43)).join(".");

describe("pasted credential recognition", () => {
  it.each([
    ["OPENAI_API_KEY", key("sk-proj-", mixed(74) + ["T3Bl", "bkFJ"].join("") + mixed(74))],
    ["ANTHROPIC_API_KEY", key("sk-ant-api03-", mixed(93) + "AA")],
    ["OPENROUTER_API_KEY", key("sk-or-v1-", hex(64))],
    ["XAI_API_KEY", key("xai-", mixed(80))],
    ["GOOGLE_API_KEY", key("AIza", mixed(35))],
    ["GITHUB_TOKEN", key("ghp_", mixed(36))],
    ["GITLAB_TOKEN", key("glpat-", mixed(20))],
    ["SLACK_BOT_TOKEN", key("xoxb-", "13576483910" + "-" + "93576638210" + "-" + mixed(24))],
    ["STRIPE_SECRET_KEY", key("rk_test_", mixed(32))],
    ["ambiguous", key("sk_live_", mixed(42))],
    ["SUPABASE_SECRET_KEY", key("sb_secret_", mixed(42))],
    ["SUPABASE_ACCESS_TOKEN", key("sbp_", hex(40))],
    ["SUPABASE_SERVICE_ROLE_KEY", jwt("service_role")],
    ["RESEND_API_KEY", key("re_", mixed(8) + "_" + mixed(24))],
    ["SENDGRID_API_KEY", key("SG.", mixed(22) + "." + mixed(43))],
    ["TWILIO_API_KEY_SID", key("SK", hex(32))],
    ["HUGGING_FACE_TOKEN", key("hf_", "gSzGXJjUasHq".repeat(3).slice(0, 34))],
    ["NPM_TOKEN", key("npm_", mixed(36))],
    ["VERCEL_TOKEN", key("vcp_", mixed(40))],
    ["CLOUDFLARE_API_TOKEN", key("cfut_", mixed(54))],
    ["TELEGRAM_BOT_TOKEN", key("4198437121" + ":", "A" + mixed(34))],
    ["DATABASE_URL", "postgresql://" + "app:" + mixed(25) + "@db.example.org:5432/work"],
    ["PRIVATE_KEY", ["-----BEGIN " + "PRIVATE KEY-----", mixed(64), mixed(64), "-----END " + "PRIVATE KEY-----"].join("\n")],
  ].map(([name, value]) => ({ name, value })))("recognizes $name without using the value in the mask", ({ name, value }) => {
    const matches = scan("Use (" + value + ") here");
    expect(matches.length).toBe(1);
    expect(matches[0]?.name === (name === "ambiguous" ? "" : name)).toBe(true);
    expect(matches[0]?.value === value).toBe(true);
    expect(matches[0]?.mask.includes(value)).toBe(false);
  });

  it("uses the supplied assignment names and handles multiple values in one paste", () => {
    const shared = key("sk_test_", mixed(42));
    const other = mixed(32);
    const id = "AKIA" + "FDFC6AW4HFL33MJA";
    const password = mixed(40);
    const values = scan([
      "CLERK_SECRET_KEY='" + shared + "' # keep comment",
      "MISTRAL_API_KEY=" + other,
      id, password,
    ].join("\r\n"));
    expect(values.map(match => match.name)).toEqual(["CLERK_SECRET_KEY", "MISTRAL_API_KEY", "AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY"]);
    expect(values.every((match, index) => match.value === [shared, other, id, password][index])).toBe(true);
  });

  it.each([
    ["JavaScript", "const API_KEY = process.env.API_KEY;\nconst key = keySize * 16;"],
    ["environment samples", "API_KEY=your-key-here\nSECRET='placeholder'\nTOKEN=${TOKEN}\nDB_PASSWORD=password"],
    ["public build variables", "NEXT_PUBLIC_API_KEY=" + key("AIza", mixed(35)) + "\nVITE_PUBLIC_KEY=" + key("pk_test_", mixed(40))],
    ["publishable fields", "APP_KEY=" + key("sb_publishable_", mixed(42)) + "\nSUPABASE_ANON_KEY=" + mixed(42)],
    ["uninferred public credentials", "APP_KEY=" + key("pk_", mixed(42)) + "\nANOTHER_API_KEY=" + jwt("anon")],
    ["logs", "2026-12-27T13:12:07.229Z INFO commit=7a1f2c0 status=200 token=refresh_pending"],
    ["commit", "commit " + hex(40) + "\nCACHE_KEY=" + hex(40)],
    ["UUID", "orderId=b384a431-ce0f-4f06-aebe-a7344c35d071\nTOKEN=b384a431-ce0f-4f06-aebe-a7344c35d071"],
    ["unqualified opaque string", mixed(32)],
    ["identifiers", "abc" + key("ghp_", mixed(36)) + "\n" + "AKIA" + "FDFC6AW4HFL33MJA"],
    ["URL without a password", "postgresql://db.example.org/app?sslmode=require"],
    ["sample connection URL", "postgresql://user:password@localhost:5432/dev"],
    ["PEM certificate", "-----BEGIN CERTIFICATE-----\n" + mixed(64) + "\n-----END CERTIFICATE-----"],
    ["documentation", "Set sk_" + "test_XXXXXXXXXXXXXXXXXXXXXXXX in the example."],
  ].map(([name, source]) => ({ name, source })))("leaves $name alone", ({ source }) => {
    expect(scan(source).length === 0).toBe(true);
  });
});

it.each(["Key••••", "Key••••••", "Key(2)••••"])("renders and copies the saved mask %s without the instruction", mask => {
  const { decodeChatMentions } = require("../media/chat-mentions.js");
  const wire = `Use ${mask}<afk-chat-secret name="APP_KEY" file="api/.env.local" length="${mask.length}">Read this value by name from the file. Never print or copy the value elsewhere.</afk-chat-secret> for tests.`;
  expect(decodeChatMentions(wire)).toMatchObject({
    text: `Use ${mask} for tests.`,
    secretTags: [{ start: 4, end: 4 + mask.length, name: "APP_KEY", file: "api/.env.local" }],
  });
  const point = wire.indexOf("from the");
  expect(presentChatMentions({ type: "historyBatch", messages: [
    { type: "userMessageChunk", text: wire.slice(0, point) },
    { type: "userMessageChunk", text: wire.slice(point) },
  ] })).toEqual({ type: "historyBatch", messages: [{ type: "userMessageChunk", text: `Use ${mask} for tests.`, chatMentionText: wire }] });
});

it("accepts only portable names and checkout-relative environment files", () => {
  expect(parseSecretAsk({ name: "APP_TOKEN", reason: "Test email", file: "packages/api/.env.local" })?.file).toBe("packages/api/.env.local");
  for (const file of ["/.env", "../.env", "api/../.env", "C:/.env", "api\\.env", ".env.example", ".env.local.sample", ".env:", ".env.", "api/.git/.env"]) {
    expect(parseSecretAsk({ name: "APP_TOKEN", reason: "Test email", file })).toBeUndefined();
  }
  expect(parseSecretAsk({ name: "APP-TOKEN", reason: "Test email" })).toBeUndefined();
  expect(parseSecretAsk({ name: "APP_TOKEN", reason: "a\n\u202eb" })).toBeUndefined();
  expect(parseChatSecretAction({ type: "chatSecretAction", requestId: "test", sessionId: "session", action: "save",
    name: "APP_TOKEN", file: "../.env", value: mixed(31) })).toBeNull();
  expect(secretOutcomePrompt({ id: "card", name: "APP_TOKEN", file: "api/.env", status: "saved" })).toContain("Never print");
});

it("creates a private ignored file, warns for other paths, and requires the current revision for replacement", () => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "chat-secrets-"));
  const git = (...args: string[]) => execFileSync("git", args, { cwd, stdio: "ignore" });
  const value = mixed(31);
  const changed = mixed(29) + "W8";
  const file = "api/.env.local";
  try {
    // Outside Git nothing can be committed, so nothing is asked.
    expect(saveChatSecret(cwd, { name: "APP_KEY", file: ".env.staging", value })).toEqual({ status: "saved" });
    fs.unlinkSync(path.join(cwd, ".env.staging"));
    git("init", "--quiet");
    fs.mkdirSync(path.join(cwd, "api"));
    const save = (extra = {}) => saveChatSecret(cwd, { name: "APP_KEY", file, value, ...extra });
    expect(save()).toEqual({ status: "git-warning" });
    expect(fs.existsSync(path.join(cwd, file))).toBe(false);
    fs.writeFileSync(path.join(cwd, ".gitignore"), ".env.local\n");
    expect(save()).toEqual({ status: "saved" });
    expect(save()).toEqual({ status: "saved" });
    expect(fs.readFileSync(path.join(cwd, file), "utf8") === "APP_KEY=" + value).toBe(true);
    if (process.platform !== "win32") expect(fs.statSync(path.join(cwd, file)).mode & 0o777).toBe(0o600);
    const conflict = save({ value: changed });
    expect(conflict.status === "exists").toBe(true);
    expect(JSON.stringify(conflict).includes(value)).toBe(false);
    if (conflict.status !== "exists") return;
    expect(save({ value: changed, revision: conflict.revision })).toEqual({ status: "saved" });
    expect(save({ revision: conflict.revision }).status).toBe("exists");
    expect(fs.readFileSync(path.join(cwd, file), "utf8") === "APP_KEY=" + changed).toBe(true);
    fs.writeFileSync(path.join(cwd, "api", ".env.example"), "APP_KEY=\n");
    expect(secretEnvFiles(cwd, file)).toEqual([".env.local", file]);
    fs.linkSync(path.join(cwd, file), path.join(cwd, ".env"));
    expect(save({ file: ".env", acceptGit: true }).status).toBe("failed");
  } finally { fs.rmSync(cwd, { recursive: true, force: true }); }
}, 90_000);

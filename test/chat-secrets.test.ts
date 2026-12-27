import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, expect, it } from "vitest";
import { parseChatSecretAction, parseSecretAsk, secretOutcomePrompt } from "../src/chat-secret-request";
import { presentChatMentions } from "../src/chat-mentions";
import { saveChatSecret, secretEnvFiles } from "../src/env-file";

const { scan } = require("../media/chat-secret-formats.js") as {
  scan: (source: string) => { name: string; mask: string; value: string; start: number; end: number; guessed?: boolean }[];
};
const mixed = (length: number) => "K7nP4f9RvSaW2q".repeat(Math.ceil(length / 14)).slice(0, length);
const hex = (length: number) => "83ea0b62c7f1".repeat(Math.ceil(length / 12)).slice(0, length);
const key = (prefix: string, value: string) => prefix + value;
const jwt = (role: string) => [{ alg: "HS256", typ: "JWT" }, { iss: "supabase", role }]
  .map(part => Buffer.from(JSON.stringify(part)).toString("base64url")).concat(mixed(43)).join(".");

describe("pasted credential recognition", () => {
  it.each(["sk-", "key_", "secret.", "token-", "pat_", "api_", "auth."])("guesses a credential after %s", prefix => {
    expect(scan(prefix + mixed(32)).map(({ name, guessed }) => ({ name, guessed }))).toEqual([{ name: "", guessed: true }]);
  });

  it("keeps common opaque identifiers, links, filenames and integrity hashes", () => {
    const body = mixed(40);
    const examples = ["price_", "cus_", "req_", "msg_", "toolu_", "pk_live_", "sha512-", ".token_", "test-token_"].map(prefix => prefix + body);
    examples.push("https://example.org/key_" + body, "key_" + body + ".json", "token_" + hex(40), "token_" + body.toLowerCase());
    expect(scan(examples.join("\n")).length).toBe(0);
  });

  it.each([
    ["NETLIFY_AUTH_TOKEN", "nfp_", mixed(36)], ["GROQ_API_KEY", "gsk_", mixed(52)],
    ["PERPLEXITY_API_KEY", "pplx-", mixed(48)], ["REPLICATE_API_TOKEN", "r8_", mixed(37)],
    ["LINEAR_API_KEY", "lin_api_", mixed(40)], ["NOTION_TOKEN", "ntn_", "12345678901" + mixed(35)],
    ["FIGMA_ACCESS_TOKEN", "figd_", mixed(40)], ["DIGITALOCEAN_ACCESS_TOKEN", "dop_v1_", hex(64)],
    ["SHOPIFY_ACCESS_TOKEN", "shpat_", hex(32)], ["SENTRY_AUTH_TOKEN", "sntryu_", hex(64)],
    ["DOPPLER_TOKEN", "dp.st.stage.", mixed(43)], ["DATABRICKS_TOKEN", "dapi", hex(32)],
    ["POSTMAN_API_KEY", "PMAK-", hex(24) + "-" + hex(34)], ["POSTHOG_PERSONAL_API_KEY", "phx_", mixed(46)],
    ["PINECONE_API_KEY", "pcsk_", mixed(6) + "_" + mixed(63)], ["PLANETSCALE_PASSWORD", "pscale_pw_", mixed(43)],
  ])("recognizes %s as a known format", (name, prefix, body) => {
    expect(scan(prefix + body).map(match => match.name)).toEqual([name]);
  });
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
    ["STRIPE_SECRET_KEY", key("sk_test_", mixed(24))],
    ["STRIPE_SECRET_KEY", key("rk_live_", "51" + mixed(97))],
    ["STRIPE_SECRET_KEY", key("rk_test_", "51" + mixed(105))],
    ["STRIPE_SECRET_KEY", key("sk_live_", "51" + mixed(97))],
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

  it("hides a private key under a public name without saving it there", () => {
    const names = (text: string) => scan(text).map(match => [match.name, !!match.assignedName]);
    expect(names("NEXT_PUBLIC_SUPABASE_ANON_KEY=" + key("sb_secret_", mixed(42)))).toEqual([["SUPABASE_SECRET_KEY", false]]);
    expect(names("VITE_PUBLIC_KEY=" + key("sk_live_", mixed(42)))).toEqual([["", false]]);
    expect(names("VITE_GEMINI_API_KEY=" + key("AIza", mixed(35)))).toEqual([["GOOGLE_API_KEY", false]]);
  });

  it("guesses an unknown key after a name that doesn't say it is one", () => {
    const value = key("token_", mixed(32));
    expect(scan("RAILWAY=" + value).map(match => [match.name, match.guessed, match.value === value])).toEqual([["RAILWAY", true, true]]);
    expect(scan("APP_TOKEN=" + value).map(match => [match.name, !!match.guessed])).toEqual([["APP_TOKEN", false]]);
    expect(scan("https://example.org/?next=" + value)).toEqual([]);
    expect(scan("SERVICE=" + value + "==").map(match => match.value === value + "==")).toEqual([true]);
    expect(scan("use " + value + "== here").map(match => match.value === value + "==")).toEqual([true]);
    for (const joint of ["+", "/", "~", "!", "&", "==/"]) expect(scan("SERVICE=" + value + joint + mixed(9))).toEqual([]);
    for (const line of ["export RAILWAY=" + value + ";", "HEADER=\"Bearer " + value + "\"", "Use " + value + "!",
      "RAILWAY=" + value + " npm start", "export RAILWAY=" + value + "; npm run dev", "RAILWAY =" + value, "curl -H " + value + " && ls"]) {
      expect(scan(line).map(match => match.value === value)).toEqual([true]);
    }
    const deepseek = key("sk-", hex(32));
    expect(scan("export DEEPSEEK_API_KEY=" + deepseek + ";").map(match => match.value === deepseek)).toEqual([true]);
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

  it("uses a provider name only when context identifies an otherwise opaque format", () => {
    const deep = key("sk-", hex(32));
    const rail = "b384a431-ce0f-4f06-aebe-a7344c35d071";
    const upstash = mixed(48) + "=";
    expect(scan([deep, rail, upstash].join("\n")).map(({ name, guessed }) => ({ name, guessed }))).toEqual([{ name: "", guessed: true }]);
    expect(scan(`DEEPSEEK_API_KEY=${deep}\nRAILWAY_TOKEN=${rail}\nUPSTASH_REDIS_REST_TOKEN=${upstash}`).map(match => match.name))
      .toEqual(["DEEPSEEK_API_KEY", "RAILWAY_TOKEN", "UPSTASH_REDIS_REST_TOKEN"]);
    expect(scan(key("napi_", mixed(64))).map(match => match.name)).toEqual(["NEON_API_KEY"]);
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

it("keeps temporary name instructions out of the replay and its display", () => {
  const mask = "Key••••";
  const wire = `${mask}<afk-chat-secret name="TEMP_KEY_3" file=".env.local" length="7">Rename the variable in place without reading or printing the value. Ask what it is for if unclear.</afk-chat-secret>`;
  const { decodeChatMentions } = require("../media/chat-mentions.js");
  expect(decodeChatMentions(wire)).toMatchObject({ text: mask, secretTags: [{ name: "TEMP_KEY_3", file: ".env.local" }] });
  expect(presentChatMentions({ type: "userMessage", text: wire })).toMatchObject({ text: mask, chatMentionText: wire });
});

it("reuses the temporary name on retry and allocates around occupied names for a different value", () => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "chat-temp-names-"));
  const file = ".env.local";
  const value = mixed(31);
  const existing = `TEMP_KEY_1=${value}\nTEMP_KEY_2=one\nTEMP_KEY_2=two\n` + "temp_key_4=other\n";
  try {
    fs.writeFileSync(path.join(cwd, file), existing);
    const request = parseChatSecretAction({ type: "chatSecretAction", action: "save", sessionId: "chat", requestId: "save", file,
      name: "TEMP_KEY_1", value, autoName: true });
    expect(request?.type === "chatSecretAction" && request.action === "save" && request.autoName).toBe(true);
    expect(saveChatSecret(cwd, { file, name: "TEMP_KEY_3", value, autoName: true })).toEqual({ status: "saved", name: "TEMP_KEY_1" });
    expect(fs.readFileSync(path.join(cwd, file), "utf8") === existing).toBe(true);
    const different = ["Ab3F9m7R", "xX4z6P2L", "bK1w3J5Q"].join("");
    const newSave = { file, name: "TEMP_KEY_1", value: different, autoName: true } as const;
    expect(saveChatSecret(cwd, newSave)).toEqual({ status: "saved", name: "TEMP_KEY_3" });
    expect(saveChatSecret(cwd, newSave)).toEqual({ status: "saved", name: "TEMP_KEY_3" });
    expect(fs.readFileSync(path.join(cwd, file), "utf8") === existing + `TEMP_KEY_3=${different}\n`).toBe(true);
  } finally { fs.rmSync(cwd, { recursive: true, force: true }); }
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

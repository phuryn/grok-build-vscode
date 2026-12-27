(function () {
  "use strict";

  // Formats and their upstream rules are recorded in docs/chat-secret-formats.md.
  // The label is limited to a public prefix and three characters of the value.
  const formats = [
    ["ANTHROPIC_API_KEY", /sk-ant-(?:api03|admin01)-/, /[A-Za-z0-9_-]{93}AA/],
    ["OPENROUTER_API_KEY", /sk-or-v1-/, /[a-f0-9]{64}/],
    ["OPENAI_API_KEY", /sk-(?:(?:proj|svcacct|admin)-)?/, /(?:[A-Za-z0-9_-]{74}T3BlbkFJ[A-Za-z0-9_-]{74}|[A-Za-z0-9_-]{58}T3BlbkFJ[A-Za-z0-9_-]{58}|[A-Za-z0-9]{20}T3BlbkFJ[A-Za-z0-9]{20})/],
    ["XAI_API_KEY", /xai-/, /[A-Za-z0-9_]{80}/],
    ["GOOGLE_API_KEY", /AIza/, /[A-Za-z0-9_-]{35}/],
    ["GITHUB_TOKEN", /gh[pousr]_/, /[A-Za-z0-9]{36}/],
    ["GITHUB_TOKEN", /github_pat_/, /[A-Za-z0-9_]{82}/],
    ["GITLAB_TOKEN", /glpat-/, /(?:[A-Za-z0-9_-]{27,300}\.[a-z0-9]{9}|[A-Za-z0-9_-]{20}(?!\.\w))/],
    ["GITLAB_TOKEN", /(?:glrt|gldt|glsoat)-/, /[A-Za-z0-9_-]{20}/],
    ["SLACK_BOT_TOKEN", /xoxb-/, /\d{10,13}-\d{10,13}-[A-Za-z0-9]{20,40}/],
    ["SLACK_USER_TOKEN", /xoxp-/, /(?:\d{10,13}-){3}[A-Za-z0-9]{28,34}/],
    ["SLACK_APP_TOKEN", /xapp-/, /\d-[A-Z0-9]{8,14}-\d{9,14}-[a-f0-9]{48,80}/],
    ["STRIPE_SECRET_KEY", /rk_(?:live|test)_/, /[A-Za-z0-9]{24,247}/],
    ["STRIPE_SECRET_KEY", /sk_(?:live|test)_/, /(?:[A-Za-z0-9]{24,31}|51[A-Za-z0-9]{85,245})/],
    ["", /sk_(?:live|test)_/, /[A-Za-z0-9]{20,247}/],
    ["SUPABASE_SECRET_KEY", /sb_secret_/, /[A-Za-z0-9_-]{20,100}/],
    ["SUPABASE_ACCESS_TOKEN", /sbp_/, /[a-f0-9]{40}/],
    ["RESEND_API_KEY", /re_/, /[1-9A-HJ-NP-Za-km-z]{8}_[1-9A-HJ-NP-Za-km-z]{24}/],
    ["SENDGRID_API_KEY", /SG\./, /[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{43}/],
    ["TWILIO_API_KEY_SID", /SK/, /[A-Fa-f0-9]{32}/],
    ["HUGGING_FACE_TOKEN", /hf_/, /[A-Za-z]{34}/],
    ["HUGGING_FACE_TOKEN", /api_org_/, /[A-Za-z]{34}/],
    ["NPM_TOKEN", /npm_/, /[A-Za-z0-9]{36}/],
    ["VERCEL_TOKEN", /vc[pt]_/, /[A-Za-z0-9_-]{24,100}/],
    ["CLOUDFLARE_API_TOKEN", /cf[ua]t_/, /[A-Za-z0-9_-]{48,100}/],
    ["CLOUDFLARE_ORIGIN_CA_KEY", /v1\.0-/, /[a-f0-9]{24}-[a-f0-9]{146}/],
    ["NETLIFY_AUTH_TOKEN", /nf[pcoub]_/, /[A-Za-z0-9]{36}/],
    ["GROQ_API_KEY", /gsk_/, /[A-Za-z0-9]{52}/],
    ["PERPLEXITY_API_KEY", /pplx-/, /[A-Za-z0-9]{48}/],
    ["REPLICATE_API_TOKEN", /r8_/, /[A-Za-z0-9_-]{37}/],
    ["LINEAR_API_KEY", /lin_api_/, /[A-Za-z0-9]{40}/],
    ["NOTION_TOKEN", /ntn_/, /\d{11}[A-Za-z0-9]{35}/],
    ["FIGMA_ACCESS_TOKEN", /figd_/, /[A-Za-z0-9_-]{40,200}/],
    ["DIGITALOCEAN_ACCESS_TOKEN", /do[opr]_v1_/, /[a-f0-9]{64}/],
    ["SHOPIFY_ACCESS_TOKEN", /shp(?:at|ca|pa)_/, /[A-Fa-f0-9]{32}/],
    ["SHOPIFY_API_SECRET", /shpss_/, /[A-Fa-f0-9]{32}/],
    ["SENTRY_AUTH_TOKEN", /sntryu_/, /[a-f0-9]{64}/],
    ["SENTRY_AUTH_TOKEN", /sntrys_/, /eyJ[A-Za-z0-9+/]{60,450}={0,2}_[A-Za-z0-9+/]{43}(?![+/=])/],
    ["DOPPLER_TOKEN", /dp\.(?:ct|pt|st(?:\.[a-z0-9_-]{2,35})?|sa|scim|audit)\./, /[A-Za-z0-9]{40,44}/],
    ["DATABRICKS_TOKEN", /dapi/, /[a-f0-9]{32}(?:-\d)?/],
    ["POSTMAN_API_KEY", /PMAK-/, /[A-Fa-f0-9]{24}-[A-Fa-f0-9]{34}/],
    ["POSTHOG_PERSONAL_API_KEY", /phx_/, /[A-Za-z0-9_]{43,48}/],
    ["PINECONE_API_KEY", /pcsk_/, /[A-Za-z0-9]{5,6}_[A-Za-z0-9]{63}/],
    ["NEON_API_KEY", /napi_/, /[A-Za-z0-9_-]{64}/],
    ["PLANETSCALE_SERVICE_TOKEN", /pscale_tkn_/, /[A-Za-z0-9_-]{32,64}/],
    ["PLANETSCALE_OAUTH_TOKEN", /pscale_oauth_/, /[A-Za-z0-9_-]{32,64}/],
    ["PLANETSCALE_PASSWORD", /pscale_pw_/, /[A-Za-z0-9_-]{32,64}/],
    ["AIRTABLE_TOKEN", /pat/, /[A-Za-z0-9]{14}\.[a-f0-9]{64}/],
    ["RUBYGEMS_API_KEY", /rubygems_/, /[a-f0-9]{48}/],
    ["GRAFANA_SERVICE_ACCOUNT_TOKEN", /glsa_/, /[A-Za-z0-9]{32}_[A-Fa-f0-9]{8}/],
    ["TELEGRAM_BOT_TOKEN", /(?=\d)/, /\d{5,16}:A[A-Za-z0-9_-]{34}/],
  ].map(([name, prefix, body]) => ({
    name, maskPrefix: prefix.source === "(?=\\d)" ? "BotToken" : prefix.source,
    pattern: new RegExp("(?<![\\w-])(" + prefix.source + ")(" + body.source + ")(?![\\w-])", "g"),
  }));
  const publicName = /^(?:(?:NEXT_PUBLIC|NUXT_PUBLIC|PUBLIC|VITE|REACT_APP|EXPO_PUBLIC|SVELTEKIT_PUBLIC|GATSBY|VUE_APP|ANGULAR_PUBLIC)_|.*_(?:PUBLISHABLE|ANON|PUBLIC)(?:_|$))/i;
  const publicValue = /^(?:pk_|sb_publishable_)/i;
  const sensitiveName = /(?:^|_)(?:KEY|SECRET|TOKEN|PASSWORD)(?:_|$)/i;
  const awsId = /^(?:AKIA|ASIA|ABIA|ACCA|A3T[A-Z0-9])[A-Z2-7]{16}$/;
  const awsSecret = /^[A-Za-z0-9/+]{40}$/;
  const uuid = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i;
  const namedFormats = [
    [/^POSTMARK_(?:SERVER_|ACCOUNT_)?(?:API_)?TOKEN$/, uuid],
    [/^RAILWAY_(?:(?:PROJECT|ACCOUNT|TEAM|API)_)?TOKEN$/, uuid],
    [/^DEEPSEEK_API_KEY$/, /^sk-[a-z0-9]{32}$/],
    [/^UPSTASH_REDIS_REST_TOKEN$/, /^[A-Za-z0-9_-]{40,}={0,2}$/],
    [/^TWILIO_(?:API_KEY_SECRET|API_SECRET|AUTH_TOKEN)$/, /^[a-f0-9]{32}$/i],
    [/^CLOUDFLARE_API_KEY$/, /^[a-f0-9]{37}$/i],
  ];
  const jwtValue = /^eyJ[A-Za-z0-9_-]+\.eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{20,}$/;
  const placeholder = /^(?:example|sample|demo|dummy|fake|test|mock|placeholder|your|replace|change.?me|not.?a.?secret|redacted|password|secret|token)(?:[-_].*|\d*)$/i;
  const maskPrefixes = [...new Set(formats.map(({ maskPrefix }) => maskPrefix)),
    "DatabaseURL", "ServiceRole", "PrivateKey", "AccessSecret", "Key", "SlackWebhook", "AKIA", "ASIA", "ABIA", "ACCA", "A3T[A-Z0-9]"];
  const maskSuffix = /(?:\(\d{1,3}\))?•{4,}/;
  const visiblyHidden = new RegExp(`(?:${maskPrefixes.join("|")})[\\w.-]{0,3}${maskSuffix.source}`, "g");
  const mask = (label, sample = "") => label + sample.slice(0, 3) + "••••";

  const credentialPrefix = /(?<![\w./:@%+=?&#-])(?:sk|key|secret|token|pat|api(?:[_-]key)?|auth(?:[_-]token)?|access[_-]token|whsec)[_.-](?:(?:live|test|prod)[_.-])?([A-Za-z0-9][A-Za-z0-9_-]{23,127})={0,2}(?![\w/+-]|\.[\w./])/gi;

  function looksLikeAssignedSecret(value) {
    return value.length >= 16 && /^[A-Za-z0-9_/+.\-!@%~^&]+={0,2}$/.test(value) &&
      !uuid.test(value) && !jwtValue.test(value) && !/^[a-f0-9]{7,64}$/i.test(value) && !placeholder.test(value) &&
      /[a-z]/.test(value) && /[A-Z]/.test(value) && /\d/.test(value) && new Set(value).size >= 10;
  }

  function scan(text) {
    if (text.length < 16) return [];
    const matches = [];
    const add = (start, end, name, label) => matches.push({ start, end, name, mask: label });
    for (const { name, pattern } of formats) {
      for (const match of text.matchAll(pattern)) {
        const [, prefix, body] = match;
        if (placeholder.test(body) || new Set(body).size < 6) continue;
        const label = prefix ? mask(prefix, body) : mask("BotToken");
        add(match.index, match.index + match[0].length, name, label);
      }
    }
    const slackWebhook = /\bhttps:\/\/hooks\.slack\.com\/services\/[TB][A-Z0-9]{8,14}\/[TB][A-Z0-9]{8,14}\/[A-Za-z0-9]{24}\b/g;
    for (const match of text.matchAll(slackWebhook)) {
      add(match.index, match.index + match[0].length, "SLACK_WEBHOOK_URL", mask("SlackWebhook"));
    }
    const jwt = /(?<![\w-])eyJ[A-Za-z0-9_-]+\.(eyJ[A-Za-z0-9_-]+)\.[A-Za-z0-9_-]{43}(?![\w-])/g;
    for (const match of text.matchAll(jwt)) {
      try {
        const claims = JSON.parse(atob(match[1].replace(/-/g, "+").replace(/_/g, "/")));
        if (claims.iss === "supabase" && claims.role === "service_role") {
          add(match.index, match.index + match[0].length, "SUPABASE_SERVICE_ROLE_KEY", mask("ServiceRole"));
        }
      } catch { /* a generic or malformed JWT has no supported identity */ }
    }
    const connection = /\b(?:postgres(?:ql)?|mysql|mariadb|mongodb(?:\+srv)?|redis(?:s)?|amqp(?:s)?|mssql):\/\/[^\s<>"'`]+/gi;
    for (const match of text.matchAll(connection)) {
      const url = match[0].replace(/[),;.!\]}]+$/, "");
      try {
        const password = decodeURIComponent(new URL(url).password);
        if (password && !placeholder.test(password) && !/^[*$]/.test(password)) {
          add(match.index, match.index + url.length, "DATABASE_URL", mask("DatabaseURL"));
        }
      } catch { /* malformed or interrupted URLs are not credentials */ }
    }
    const pem = /-----BEGIN ((?:[A-Z0-9]+ )*PRIVATE KEY)-----\r?\n(?:Proc-Type: 4,ENCRYPTED\r?\nDEK-Info: [A-Z0-9-]+,[A-Fa-f0-9]+\r?\n\r?\n)?(?:[A-Za-z0-9+/=]+\r?\n){1,1500}-----END \1-----/g;
    for (const match of text.matchAll(pem)) {
      if (match[0].length >= 100) add(match.index, match.index + match[0].length, "PRIVATE_KEY", mask("PrivateKey"));
    }

    // A standalone access-key ID is an identifier. A strict adjacent pair
    // marks both halves without guessing from a bare 40-character string.
    const awsPair = /^(\s*)((?:AKIA|ASIA|ABIA|ACCA|A3T[A-Z0-9])[A-Z2-7]{16})[ \t\r\n]+([A-Za-z0-9/+]{40})[ \t]*$/gm;
    for (const match of text.matchAll(awsPair)) {
      const first = match.index + match[1].length;
      const second = match.index + match[0].lastIndexOf(match[3]);
      add(first, first + match[2].length, "AWS_ACCESS_KEY_ID", mask(match[2].slice(0, 4), match[2].slice(4)));
      add(second, second + match[3].length, "AWS_SECRET_ACCESS_KEY", mask("AccessSecret"));
    }

    const assignments = [];
    const assignment = /^[ \t]*(?:export[ \t]+)?([A-Za-z_]\w{0,255})[ \t]*=[ \t]*(?:"([^"\r\n]*)"|'([^'\r\n]*)'|([^ \t\r\n#"'=][^ \t\r\n#"']*))?[ \t]*(?:#[^\r\n]*)?\r?$/gm;
    for (const match of text.matchAll(assignment)) {
      const [, name, double, single, unquoted] = match;
      const value = double ?? single ?? unquoted;
      if (!value) continue;
      const relative = /^[^=]*=[ \t]*["']?/.exec(match[0])[0].length;
      const start = match.index + relative;
      const end = start + value.length;
      const skip = publicName.test(name) || publicValue.test(value);
      assignments.push({ start, end, name, skip });
      if (skip) continue;
      if ((name === "AWS_ACCESS_KEY_ID" && awsId.test(value)) ||
          (name === "AWS_SECRET_ACCESS_KEY" && awsSecret.test(value) && new Set(value).size >= 12) ||
          namedFormats.some(([field, format]) => field.test(name) && format.test(value)) ||
          (sensitiveName.test(name) && looksLikeAssignedSecret(value))) {
        add(start, end, name, mask("Key"));
      }
    }
    const guess = (source, offset, whole) => {
      for (const match of source.matchAll(credentialPrefix)) {
        const body = match[1];
        if (whole && match[0].length !== source.length) continue;
        if (looksLikeAssignedSecret(body) || (/^sk-[a-z0-9]{32}$/.test(match[0]) && /[a-z]/.test(body) && /\d/.test(body) && new Set(body).size >= 12)) {
          const start = offset + match.index;
          matches.push({ start, end: start + match[0].length, name: "", mask: mask("Key"), guessed: true });
        }
      }
    };
    guess(text, 0);
    // The general rule skips text after "=", as in a URL. A line of NAME=value isn't one.
    for (const { start, end } of assignments) guess(text.slice(start, end), start, true);
    matches.sort((a, b) => a.start - b.start || b.end - a.end);
    const entries = [];
    let tail = 0;
    let assignmentIndex = 0;
    for (const match of matches) {
      if (match.start < tail) continue;
      while (assignments[assignmentIndex]?.end <= match.start) assignmentIndex++;
      const field = assignments[assignmentIndex];
      if (field && field.start <= match.start && field.end >= match.end) {
        // A private key under a public name is a mistake: hide it, and never save it
        // under that name. Google keys are often meant to be public, except for Gemini.
        if (field.skip && (match.guessed || (match.name === "GOOGLE_API_KEY" && !/GEMINI/i.test(field.name)))) continue;
        if (!field.skip) {
          match.name = field.name;
          match.assignedName = true;
          if (sensitiveName.test(field.name)) delete match.guessed;
        }
      }
      const raw = text.slice(match.start, match.end);
      entries.push({ ...match, raw, value: raw.replace(/\r\n/g, "\n") });
      tail = match.end;
    }
    return entries;
  }

  const api = { scan, visiblyHidden, maskSuffix };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else globalThis.GrokChatSecretFormats = api;
})();

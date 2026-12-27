# Recognized credentials in chat pastes

The composer uses local pattern matching. It does not contact a credential issuer. A bare string needs a recognizable format, a paired identifier, or a credential-bearing URL. A complete environment assignment can supply the credential name. Public assignments and common example values are excluded.

| Credential | Recognition and suggested name | Source |
| --- | --- | --- |
| OpenAI | Legacy and scoped `sk-` with the scanner’s embedded identifier, `OPENAI_API_KEY` | [Gitleaks OpenAI rule](https://github.com/gitleaks/gitleaks/blob/master/config/gitleaks.toml) |
| Anthropic | `sk-ant-api03-` and `sk-ant-admin01-`, `ANTHROPIC_API_KEY` | [Gitleaks Anthropic rules](https://github.com/gitleaks/gitleaks/blob/master/config/gitleaks.toml) |
| OpenRouter | `sk-or-v1-` with a hex suffix, `OPENROUTER_API_KEY` | [TruffleHog OpenRouter rule](https://github.com/trufflesecurity/trufflehog/blob/main/pkg/detectors/openrouter/openrouter.go) |
| xAI | `xai-` with an 80-character suffix, `XAI_API_KEY` | [TruffleHog xAI rule](https://github.com/trufflesecurity/trufflehog/blob/main/pkg/detectors/xai/xai.go) |
| Google | `AIza` with a 35-character suffix, `GOOGLE_API_KEY` | [Gitleaks GCP rule](https://github.com/gitleaks/gitleaks/blob/master/config/gitleaks.toml) |
| Mistral | The bare key has no distinctive prefix. Detect an appropriately named opaque assignment such as `MISTRAL_API_KEY`. | [TruffleHog contextual rule](https://github.com/trufflesecurity/trufflehog/pull/5729) |
| GitHub | Classic, fine-grained, app, OAuth and refresh prefixes, `GITHUB_TOKEN` | [Gitleaks GitHub rules](https://github.com/gitleaks/gitleaks/blob/master/config/gitleaks.toml) |
| GitLab | Personal, routable personal, runner, deploy and SCIM token formats, `GITLAB_TOKEN` | [Gitleaks GitLab rules](https://github.com/gitleaks/gitleaks/blob/master/config/gitleaks.toml) |
| Slack | App, bot and user tokens and incoming webhook URLs, `SLACK_APP_TOKEN`, `SLACK_BOT_TOKEN`, `SLACK_USER_TOKEN` and `SLACK_WEBHOOK_URL` | [Gitleaks Slack rules](https://github.com/gitleaks/gitleaks/blob/master/config/gitleaks.toml) |
| AWS | Access ID next to a 40-character secret, or the two named assignments, `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY` | [AWS access keys](https://docs.aws.amazon.com/IAM/latest/UserGuide/id_credentials_access-keys.html), [Gitleaks AWS access ID rule](https://github.com/gitleaks/gitleaks/blob/master/config/gitleaks.toml) |
| Stripe and Clerk | Shared `sk_test_` and `sk_live_` use `TEMP_KEY_1`, then numbered names. A restricted `rk_` uses `STRIPE_SECRET_KEY`. A named assignment keeps its own name. Publishable keys are excluded. | [Stripe API keys](https://docs.stripe.com/keys), [Clerk key types](https://clerk.com/docs/guides/secure/rotate-api-keys), [Gitleaks restricted key rule](https://github.com/gitleaks/gitleaks/blob/master/config/gitleaks.toml) |
| Supabase | `sb_secret_`, `sbp_`, and legacy JWTs with the specific issuer and service role, `SUPABASE_SECRET_KEY`, `SUPABASE_ACCESS_TOKEN`, or `SUPABASE_SERVICE_ROLE_KEY`. Publishable and anon keys are excluded. | [Supabase key types](https://supabase.com/docs/guides/getting-started/api-keys), [Management API authentication](https://supabase.com/docs/reference/api/introduction) |
| Resend | Base58 components after `re_`, `RESEND_API_KEY` | [TruffleHog Resend rule](https://github.com/trufflesecurity/trufflehog/blob/main/pkg/detectors/resend/resend.go) |
| SendGrid | Two fixed-length components after `SG.`, `SENDGRID_API_KEY` | [Gitleaks SendGrid rule](https://github.com/gitleaks/gitleaks/blob/master/config/gitleaks.toml) |
| Postmark | A UUID has no distinctive bare shape. Detect it with a matching named token assignment. | [TruffleHog Postmark rule](https://github.com/trufflesecurity/trufflehog/blob/main/pkg/detectors/postmark/postmark.go) |
| Twilio | API key SID or a named hex secret/auth token, `TWILIO_API_KEY_SID` for the bare SID | [Gitleaks API key rule](https://github.com/gitleaks/gitleaks/blob/master/config/gitleaks.toml), [TruffleHog Twilio rule](https://github.com/trufflesecurity/trufflehog/blob/main/pkg/detectors/twilio/twilio.go) |
| Hugging Face | `hf_` or `api_org_` with a 34-letter suffix, `HUGGING_FACE_TOKEN` | [Gitleaks Hugging Face rules](https://github.com/gitleaks/gitleaks/blob/master/config/gitleaks.toml) |
| npm | `npm_` followed by 36 alphanumeric characters, `NPM_TOKEN` | [Gitleaks npm rule](https://github.com/gitleaks/gitleaks/blob/master/config/gitleaks.toml) |
| Vercel | Scannable personal and scoped token prefixes, `VERCEL_TOKEN`. An unprefixed legacy token needs an assignment. | [Vercel token formats](https://vercel.com/changelog/new-token-formats-and-secret-scanning), [TruffleHog legacy context rule](https://github.com/trufflesecurity/trufflehog/blob/main/pkg/detectors/vercel/vercel.go) |
| Cloudflare | Scannable user/account prefixes and Origin CA format, `CLOUDFLARE_API_TOKEN` or `CLOUDFLARE_ORIGIN_CA_KEY`. For an unprefixed global key, require the explicit assignment. | [Secret scanning atlas](https://secrets.kristenaing.com/detectors/cloudflareapitoken), [Gitleaks Cloudflare rules](https://github.com/gitleaks/gitleaks/blob/master/config/gitleaks.toml) |
| Telegram | Numeric bot ID and distinctive suffix, `TELEGRAM_BOT_TOKEN` | [Gitleaks Telegram rule](https://github.com/gitleaks/gitleaks/blob/master/config/gitleaks.toml) |
| Database URLs | Recognized database scheme with a non-example password in the URI, `DATABASE_URL` | [libpq URI format](https://www.postgresql.org/docs/current/libpq-connect.html#LIBPQ-CONNSTRING-URIS), [MongoDB URI format](https://www.mongodb.com/docs/manual/reference/connection-string/) |
| PEM private keys | Matching private-key boundaries and a base64 body, `PRIVATE_KEY` | [RFC 7468](https://www.rfc-editor.org/rfc/rfc7468), [Gitleaks private-key rule](https://github.com/gitleaks/gitleaks/blob/master/config/gitleaks.toml) |

These shapes provide suggestions. A password embedded in code, a vendor’s older unmarked credential, or a key entered by hand may need to be supplied through the secret card or Files.

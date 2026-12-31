# Subscription terms

Sources retrieved 2026-11-11. This records what the published text says. It is not legal advice, and it does not decide whether a use is permitted.

## Question

`PLAN.md` phase 1 lets a user run the assistant through their own signed-in `claude` CLI (and later a Google CLI). Do the providers' terms allow an open-source tool to start those CLIs on the user's behalf? And what does that imply for the hosted phase?

## Method

Read the providers' own pages first (Anthropic's Claude Code legal page, Google's Antigravity Additional Terms), then looked for official answers to the specific question "may a separate tool launch the official CLI?". Community posts and news articles were used only to find leads and are labelled as such.

## Result

### Anthropic (Claude)

Source: [Claude Code, Legal and compliance](https://code.claude.com/docs/en/legal-and-compliance). Page shows no date.

| Section | What it says |
|---|---|
| Usage policy > Authentication and credential use | Subscription OAuth is intended for purchasers of the plans and for "ordinary use of Claude Code and other native Anthropic applications". Developers building products or services on Claude's capabilities, including with the Agent SDK, should use API keys. Third parties may not offer Claude.ai login in their apps, route requests through Free, Pro, Max or Ultra credentials on behalf of their users, or collect, store or intermediate Claude.ai credentials. |
| Usage policy > Authentication and credential use (last paragraph of that part) | The restriction does not prevent an end user from signing in to the unmodified Claude Code binary with their own subscription, including where a platform hosts Claude Code. |
| Usage policy > Acceptable use | The advertised limits for the plans assume ordinary, individual use of Claude Code and the Agent SDK. |
| Legal agreements > Can customers offer Claude Code in their products? | Preinstalling or running Claude Code in a product or service (for example hosted sandboxes) requires the Commercial Terms. The binary must be unmodified, its authentication methods must not be removed or restricted, and each end user must authenticate with their own credentials; the customer may not pay for or resell usage on their behalf. |
| Same section, naming | The Claude Code and Anthropic names and logos may not be used in the product's, feature's or company's name or logo, or in a way that suggests endorsement. |

Reading for this project:

- A local tool that never touches credentials, starts the user's own unmodified `claude` binary, and uses it for that user's own practice sessions fits the carve-out's wording better than anything in the prohibitions. It is not named explicitly, and "ordinary, individual usage" is not defined. **Outcome: unclear, leaning allowed for local, user-run use.**
- A hosted service that runs Claude Code for other people falls under the "offer Claude Code in products" section and would need the Commercial Terms and per-user sign-in. The plan's hosted phase does not do this: it uses our own tool loop with API keys, which is the route the page tells developers to use. **Outcome: the hosted CLI route is out; the hosted API route is the supported one.**
- The plan's name must not include Claude, Claude Code or Anthropic.

News coverage found while searching reports technical blocking of third-party use of subscription credentials from January 2026 and a policy clarification in February 2026. Those are secondary sources and were not needed for the conclusions above.

### Google (Gemini and Antigravity)

Source: [Google Antigravity Additional Terms of Service](https://antigravity.google/terms), clause 6 (no heading; no effective date shown). The page paraphrased: using third-party software, tools or services to access the Service is a breach, the example given is using OpenClaw with Antigravity OAuth, and a breach can lead to suspension or termination of Antigravity and/or Gemini CLI accounts.

What is not answered by the page:

- Whether starting the official `agy` binary from another tool counts as "using third-party software to access the Service". There is no carve-out like Anthropic's.
- Two public questions asking exactly this have no official answer: a [Google AI developers forum thread](https://discuss.ai.google.dev/t/is-invoking-the-official-antigravity-cli-agy-print-from-a-third-party-developer-tool-an-acceptable-use/175462) (July to October 2026; only community replies, one saying it is fine, one asking for an official response) and [an issue on the Antigravity CLI repository](https://github.com/google-antigravity/antigravity-cli/issues/1493) (opened 2026-11-10, no substantive reply on 2026-11-11).

Search results also reported (secondary, not independently verified): account suspensions in 2026 for third-party tools that reach Antigravity through its sign-in, including for paying subscribers; suspensions that also block Gemini CLI access because of a shared backend (described in a [discussion on the Gemini CLI repository](https://github.com/google-gemini/gemini-cli/discussions/20632)); and a Google recommendation to use a Vertex or AI Studio API key for third-party agents rather than a product login.

**Outcome: unclear, and the downside is a suspension of the user's own Google AI access.** Treat it as not safe to ship.

### Gemini CLI

Separately from the terms, the installed `gemini` CLI no longer works for the individuals tier (see [cli-behaviour.md](cli-behaviour.md)), so it is not a candidate in any case.

### E2B (cloud sandboxes)

Source: [E2B Terms of Service](https://e2b.dev/terms), retrieved 2026-12-30. The page shows no date. Under "Prohibited Conduct" it does not allow, without E2B's permission in writing:

- giving others access to the service, whether sold, rented or free;
- making third-party applications that work with the service.

Reading for this project: playing alone in hosted mode is not affected. Letting other people play is, both on the owner's key and on their own key in our app. **Outcome: permission is needed before opening to others. The owner decided on 2026-12-30 not to ask for now, and accepts that E2B may block the account.**

| | |
|---|---|
| Asked | no |
| Answer | none |

## Evidence

The URLs above, retrieved 2026-11-11. The Anthropic and Google clause wording was read from the provider pages; forum and repository replies were read from the threads themselves.

## Decision

**Changed.** Claude CLI stays as an opt-in local option; the Google CLI route is dropped; API keys become the primary path for both providers.

## Effect on `PLAN.md`

- Section 1 and section 7: `ApiProvider` is the primary provider in both phases. `ClaudeCliProvider` is an opt-in, local-only "use my own Claude sign-in" option. The server must not read, store or forward credentials, must run the unmodified binary, and the setup screen should state that the user is using their own subscription under Anthropic's terms.
- Section 7: remove the Gemini CLI provider. Gemini is supported through `ApiProvider` with an AI Studio key. An `agy`-based provider is deferred until Google gives an official answer.
- Section 12: the hosted phase uses API keys only. It never runs Claude Code or `agy` for users.
- Naming and marketing: do not use Anthropic, Claude, Claude Code, Google, Gemini or Antigravity in the product name or logo. Plain-text statements like "works with your Claude API key" are the permitted form.
- Section 13, item 3: resolved as unclear for Claude local use (leaning allowed), unclear and risky for Google. Re-check before launch, and consider asking Anthropic via the contact route the page offers.

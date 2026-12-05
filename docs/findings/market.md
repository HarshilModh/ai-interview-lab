# Market

All pages retrieved 2026-11-11. Observations come from each vendor's own pages unless marked *secondary*. Nobody's product was used hands-on, so everything below is what the pages claim.

## Question

`PLAN.md` assumes there is no good practice platform for candidates facing AI-assisted coding rounds. Is that true, and if not, what is still open?

## Method

Two searches for candidate-side practice of AI-assisted rounds, then a read of each relevant vendor page, then a second search for CodeSignal's candidate practice. Where a page did not say something, the table says "not stated" rather than guessing.

## Result

| Platform | Who pays | Can a candidate practise with an AI assistant? | Task format | Assistant | Feedback | Source |
|---|---|---|---|---|---|---|
| **NeetCode, AI Coding Interviews** (beta) | Candidates; a "Pro" plan exists, price not stated | Yes | Three phases: Bug Fix, Implementation, Optimization; you ship passing tests, then explain your approach. Single problem or multi-file repo: not stated | "NeetBot" gives nudges and does not hand over the answer. Repo access and fallibility: not stated | End-of-session report with per-phase feedback on code and written reasoning; a Mock Interview mode adds a scored voice debrief | [neetcode.io/practice/ai-coding](https://neetcode.io/practice/ai-coding) |
| **MockIF, AI-assisted round** | Candidates; 2 credits per session, 5 free credits, credit price not stated | Yes | In-browser editor with a voice AI interviewer; Python and TypeScript. Also a debugging round (one planted bug) and an algorithm round run against tests in a sandbox. Multi-file repos: not stated | "In-editor assistant"; model, repo access, limits and fallibility: not stated | Says it scores prompt quality, verifying output, catching the model's mistakes, and explaining every line. No scale or rubric published | [mockif.com/ai-assisted-coding-interview](https://mockif.com/ai-assisted-coding-interview) |
| **interviewing.io** | Candidates; free AI interviewer and free problems, human sessions priced on a page not read | Not stated (links a blog post on one company's AI-assisted interview, contents not read) | AI interviewer for coding and system design; human mocks in a CoderPad-style environment | Not stated | Feedback at the end of each session | [interviewing.io](https://interviewing.io/) |
| **HackerRank, candidate mock interview** | Candidates; price not stated | Not stated: the AI is the interviewer | 60 minutes, algorithm and data-structure problems, Run and Submit | Not stated | "Personalized feedback" | [hackerrank.com/mock-interviews/.../coding](https://www.hackerrank.com/mock-interviews/software-engineer/coding) |
| **HackerRank, employer product** | Employers (over 2,500 customers per its own article) | Not for candidates directly | AI assistant enabled in the IDE; vendor article dated "Q3 2025" | Candidate-AI conversations are visible to interviewers and appear in reports | AI interviewer introduced April 2025 for thought process and judgment | [HackerRank article](https://www.hackerrank.com/writing/ai-assisted-ide-shootout-hackerrank-vs-codesignal-vs-coderpad-q3-2025) (vendor-written) |
| **CodeSignal** | Employers; candidates get a practice portal | Partly. AI-assisted full-stack assessment with assistant "Cosmo", configured by the employer; the standard General Coding Assessment prohibits AI (*secondary*, from CodeSignal help pages as summarised by search) | Practice portal: one question per question type, one hour, employers do not see activity, code resets every two weeks (*secondary*) | Cosmo, employer-configured | Not stated | [CodeSignal support](https://support.codesignal.com/hc/en-us/articles/21025134150423-How-do-I-practice-coding-questions-on-CodeSignal) |
| **CoderPad** | Employers | Not for candidates directly | AI assistant in custom project questions (*secondary*); the HackerRank article calls it "more basic" (a competitor's claim) | Not stated | AI-assisted review of candidate conversations (*secondary*) | Search summaries only; no primary page read |

Not checked: Educative, Final Round AI and other mock-interview products that appeared in search results.

### Gap statement

The assumption in `PLAN.md` is half wrong. Candidate-side practice for AI-assisted rounds already exists: NeetCode runs a beta with Bug Fix, Implementation and Optimization phases and an end-of-session report, and MockIF sells an AI-assisted round that claims to score prompt quality, verification and catching the model's mistakes (first two rows). The employer platforms (HackerRank, CodeSignal, CoderPad) sell the real assessments, and their candidate-side practice is thin: HackerRank's mock is an AI interviewer on algorithm problems, and CodeSignal's practice portal has one question per type (rows four to six).

What the pages do not state, and what the plan is built around, is: realistic multi-file repos with a real test suite and a terminal; a full-repo-aware assistant that sometimes gives a wrong answer and then shows which wrong answers you shipped; rule-based scoring with the rules published; a replay of the session; Java/Spring, Django and Express stacks (MockIF lists only Python and TypeScript); and a local, open-source, bring-your-own-key version (rows one and two are hosted products). Each of those is an unverified opening, because the pages are marketing and neither product was tried.

## Evidence

The URLs above, retrieved 2026-11-11. The vendor pages contain marketing claims (for example MockIF's session counts and its statement about competitors); none are relied on here.

## Decision

**Changed.** The positioning moves from "nobody does this" to "these specific things are not stated by anyone", and a hands-on check is needed before marketing claims are made.

## Effect on `PLAN.md`

- Section 2 ("What makes it worth using"): add a line that two direct competitors exist, and that the differentiators to protect are repo realism and stack coverage, the fallible assistant with a reveal, published rule-based scoring and replay, and the open-source local mode.
- Section 12 (hosted phase): pricing should be set after trying NeetCode's and MockIF's plans, since both are candidate-priced.
- Section 13, item 4: resolved as above, with one follow-up that needs a person: start a session on NeetCode's beta and on MockIF's free credits, and write down what the assistant can see and whether it ever gives a wrong answer. Account sign-up is left to the user.

## Update, 2026-12-02

Four more products, found while planning the assistant. Chai Prep and ChaiLabs come from their own pages, read on 2026-12-02. Educative and Hello Interview come from search-result summaries only (*secondary*); their pages were not read. Nobody's product was used hands-on.

| Platform | Who pays | Can a candidate practise with an AI assistant? | Task format | Assistant | Feedback | Source |
|---|---|---|---|---|---|---|
| **Chai Prep, AI Interviews** (ChaiCode) | Candidates: ₹99 for one interview or review, 5 for ₹399, credits valid 30 days, no subscription. A portal for colleges and companies is sold separately, price not stated | Yes; the assistant is what is being assessed | AI coding round, 45 to 55 minutes in four timed phases (Read 10, Fix 10, Extend 15, Make it fast 15). A small existing codebase with planted defects, hidden tests and a performance test. 51 problems; Python, TypeScript or Java. Also code review (120 pull requests, graded at a chosen level), low-level design and system design rounds with an AI interviewer that pushes back. One clock per session; closing the tab does not stop it | No tools; sees only the open file. Model, limits and fallibility: not stated | Graded on approach, control over the assistant and whether the code was run, plus hidden tests. Prompts naming the class and approach score well; pasting the problem and taking the output scores badly even when tests pass. Each problem has a written rubric applied by an "AI grader"; the rubric text is not published. The debrief quotes the candidate's prompts and lists three things to practise; it is "not a score out of ten". Where code runs is unclear: one page says everything runs in the browser, the other says sessions run "a real sandbox" | [dsa.chaicode.com/interview](https://dsa.chaicode.com/interview), [dsa.chaicode.com](https://dsa.chaicode.com/) |
| **ChaiLabs** (ChaiCode) | Candidates; first 2 chapters of every lab free with a Google or GitHub sign-in, paid plan prices not stated | Yes, as a tutor | Learning labs, not an interview round: 81 labs across many languages, a browser editor and terminal, and a container per lab with the language, database and tools installed. An "Interview bug cases" section asks you to reproduce a bug, fix it, add a test and explain it | An AI tutor in the editor that explains rather than handing over answers. Repo access and fallibility: not stated | Tests per task on Check; points; Hard mode keeps solutions locked; a certificate per finished lab | [chaicode.com/products/chailabs](https://chaicode.com/products/chailabs), [labs.chaicode.com](https://labs.chaicode.com/) |
| **Educative, AI-assisted coding** | Not read | Yes (*secondary*) | Practice for an AI-assisted coding round, in stages (*secondary*) | Can be switched on or off by stage (*secondary*) | Scoring per stage (*secondary*) | [educative.io/ai-assisted-coding](https://www.educative.io/ai-assisted-coding) |
| **Hello Interview, AI coding** | Not read | Yes (*secondary*) | An in-browser sandbox, or your own editor and AI tools (*secondary*) | Your own tools in the open-ended mode (*secondary*) | You upload your code and AI chat afterwards and get a hire or no-hire rating with feedback (*secondary*) | [hellointerview.com](https://www.hellointerview.com/learn/ai-coding/overview/how-to-prepare) |

### Gap statement, revised

Chai Prep is the closest competitor so far (row one). It already sells what milestone 4 plans: a repo-based round with planted defects and hidden tests, the assistant allowed and graded on how the candidate steers it, and a debrief that quotes the candidate's prompts. It has far more content than Rehearse (51 problems against one) and a candidate price of ₹99 per round. ChaiLabs shows that a browser editor, a terminal and a container per session are now ordinary for a large education brand (row two).

Of the differentiators in `PLAN.md` section 2, these remain unstated by any of the six products:

- **Repeatable, published rules.** Chai Prep uses an AI grader over an unpublished rubric. The same Rehearse session always gets the same scorecard, and each score shows its rule and evidence.
- **A full-repo assistant with tools, and a fallible assistant with a reveal.** Chai Prep's assistant is current-file only, and none of the pages mention planted wrong answers.
- **Tamper-proof scoring** stated as a property: protected tests restored from a baseline, a fresh sandbox per scored run, answers never reachable.
- **Local, open source and bring your own key.**
- **Session replay.**

"Multi-file repos with a real test suite" is no longer a differentiator on its own: Chai Prep states a codebase with planted defects and hidden tests, though not its size or a terminal.

Ideas worth taking from Chai Prep: the four timed phases (Read, Fix, Extend, Make it fast) as a template shape for staged rounds, and quoting the candidate's own prompts in the narrative (milestone 7).

### Decision

**Changed.** The positioning narrows to rules, confinement and openness: published repeatable scoring, a full-repo and fallible assistant, tamper-proof runs, and the local open-source mode. Hosted pricing for candidates in India is anchored by ₹99 per round. A hands-on check now matters more: one Chai Prep coding round (₹99) shows the real assistant, sandbox and debrief, and should come before the scoring rules for prompt quality and checking the AI are written. Purchase and sign-up are left to the user.

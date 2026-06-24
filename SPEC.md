# @takk/bayesconsensus - Technical Specification

**Version:** 1.0.0
**Status:** Stable
**License:** Apache-2.0

This document is the binding contract between `@takk/bayesconsensus` and its consumers. Behavior described here is covered by SemVer: breaking changes require a major version bump and a deprecation cycle (see [SEMVER POLICY](#52-semver-policy)).

---

## 1. Purpose

BayesConsensus is a universal, zero-runtime-dependency library and CLI that resolves disagreement across a fleet of agents, judges, or models with the Dawid and Skene (1979) model, so that the answer reflects who is reliable rather than who is numerous, with no ground truth supplied in advance. It does this by, transparently:

- **Collecting** votes as `(item, agent, label)` triples, where an agent may abstain on any item and need not vote on every item.
- **Inferring** the latent true label of each item AND a confusion matrix for each agent at the same time, by expectation-maximization over the votes alone.
- **Weighting** each vote by the caster's learned reliability while it infers the true labels, so a reliable minority can overrule an unreliable majority.
- **Returning** a consensus label per item with a calibrated confidence and the full posterior, not a bare tally.
- **Auditing** each agent through its estimated confusion matrix and a single reliability score.
- **Measuring** calibration by simulation, scoring accuracy and Brier against a known truth rather than asserting it.
- **Proving** the decision trail with a tamper-evident hash-chained audit log.

It is library-shaped, not service-shaped. There is no central server, no SaaS dependency, no SDK lock-in. The core is node-free; it runs in Node, edge runtimes, and the browser. It is a consensus layer for Massive Intelligence (IM) systems and for any multi-agent platform that aggregates discrete votes.

---

## 2. Public surface

### 2.1 Entry points

The package ships thirteen functional subpath exports plus `./package.json`, each with separate `import` (ESM) and `require` (CJS) conditions and matching `.d.ts` / `.d.cts` files:

| Subpath | Use |
|---|---|
| `.` | The full toolkit barrel: the facade, the Dawid-Skene core, confusion and majority primitives, calibration, the diversity diagnostic, streaming, the adapter, the audit chain, the seeded RNG, and all types |
| `./consensus` | `ConsensusModel`, the facade that fits the model and returns per-item verdicts, per-agent reliability, and the diversity diagnostic |
| `./dawidskene` | `fitDawidSkene`, `eStep`, `mStep`, and the `InferenceMode`, `DawidSkeneOptions`, `DawidSkeneFit`, `ItemPosterior` types |
| `./confusion` | `diagonalDirichletPrior`, `zeroCounts`, `normalizeConfusion`, `logConfusion`, `diagonal`, `weightedAccuracy` |
| `./vote` | `agentId`, `itemId`, `label`, `VoteSet`, and the `IndexedVotes` type |
| `./majority` | `majorityVote`, `weightedVote`, `initialSoftLabels`, and the `MajorityResult` type |
| `./calibration` | `simulateConsensus`, `measureCalibration`, `accuracyAgainstTruth`, `brierScore`, `reliabilityBins` |
| `./diversity` | `diversityReport`, `temperDistribution`, and the `DiversityReport`, `DiversityOptions`, `AgentPairCorrelation` types |
| `./online` | `OnlineConsensus`, the streaming incremental fit, and the `OnlineOptions`, `OnlineVerdict` types |
| `./adapter` | `bayesConsensusTool`, `describeTool`, `runTool`, `parseConsensusInput`, `toJsonSafe`, `TOOL_NAME` |
| `./audit` | `AuditChain`, `verifyChain`, `sha256Hex`, `GENESIS_HASH`, an append-only SHA-256 hash chain over Web Crypto |
| `./node` | `loadVotes`, `readJsonFile`, JSON and CSV vote loaders (the only Node-only entry) |
| `./edge` | The node-free core, re-exported for edge runtimes and the browser |
| `./package.json` | Manifest access for tooling |

A `bayesconsensus` binary is exposed via `package.json#bin -> ./dist/cli/index.js`.

### 2.2 Core API

#### `class ConsensusModel`

A consensus model over a fleet of agents that vote on shared items, with Dawid-Skene reliability weighting.

```ts
type InferenceMode = "soft" | "hard";

interface DawidSkeneOptions {
  labels?: readonly string[];     // fixed label space; if omitted, discovered from the votes (sorted for determinism)
  diagonalPrior?: number;         // extra Dirichlet pseudocount on each confusion-matrix diagonal; default 1
  classPriorStrength?: number;    // total Dirichlet pseudocount spread across the class prior; default 1
  maxIterations?: number;         // EM iteration cap; default 100
  tolerance?: number;             // convergence tolerance on the marginal log-likelihood; default 1e-5
  mode?: InferenceMode;           // "soft" (default, calibrated) or "hard" (Fast Dawid-Skene)
}

type ConsensusOptions = DawidSkeneOptions;

class ConsensusModel {
  constructor(options?: ConsensusOptions);
  observe(item: string, agent: string, label: string): this;   // record one vote, invalidate the cached fit
  observeVotes(votes: Iterable<Vote>): this;                    // record many votes, invalidate the cached fit
  fit(): this;                                                  // run EM now; queries fit lazily, so this is optional
  consensus(item: string): ConsensusResult;                     // one item's verdict; throws INVALID_ITEM if unseen
  reliability(agent: string): AgentReliability;                 // one agent's confusion matrix and accuracy
  aggregate(): ConsensusReport;                                 // every item's verdict and every agent's reliability
  diversity(options?: DiversityOptions): DiversityReport;       // error correlation across the fleet vs the consensus
  labels(): Label[];
  agents(): AgentId[];
  items(): ItemId[];
  snapshot(): ConsensusSnapshot;
  static fromSnapshot(snapshot: ConsensusSnapshot, options?: ConsensusOptions): ConsensusModel;
}
```

- `observe` and `observeVotes` fold votes in and invalidate the cached fit.
- `fit` runs the EM fit eagerly; `consensus`, `reliability`, and `aggregate` fit lazily on first use otherwise.
- `consensus` returns the maximum-a-posteriori label, its calibrated confidence, and the full posterior for one item.
- `aggregate` fits once and returns a posterior for every item plus a reliability report for every agent.

#### Functional core

```ts
function fitDawidSkene(votes: Iterable<Vote>, options?: DawidSkeneOptions): DawidSkeneFit;
function majorityVote(votes: Iterable<Vote>): Map<string, MajorityResult>;
function measureCalibration(spec: SimulationSpec, rng: () => number): CalibrationResult;
function mulberry32(seed: number): () => number;
function diversityReport(votes: Iterable<Vote>, reference: ReadonlyMap<string, string>, options?: DiversityOptions): DiversityReport;
function temperDistribution(distribution: Readonly<Record<string, number>>, factor: number): Record<string, number>;
```

`fitDawidSkene` is the raw EM fit behind the facade. `majorityVote` is the blind baseline and the deterministic EM initializer. `measureCalibration` simulates a fleet of known reliability and scores Dawid-Skene against majority and the truth; `mulberry32` is the seeded PRNG it consumes. `diversityReport` measures the error correlation across the fleet against a reference labelling and returns the effective number of independent voters and a confidence-discount factor; `temperDistribution` applies that factor, flattening an over-confident posterior.

#### `class OnlineConsensus`

A streaming Dawid-Skene model with incremental updates and optional exponential forgetting.

```ts
interface OnlineOptions {
  labels: readonly string[];      // the fixed label space, required up front (no mid-stream discovery)
  diagonalPrior?: number;         // default 1
  classPriorStrength?: number;    // default 1
  forgetting?: number;            // exponential decay in (0, 1]; default 1 (no forgetting)
  emIterationsPerBatch?: number;  // warm-started EM iterations per batch; default 1
}

class OnlineConsensus {
  constructor(options: OnlineOptions);
  update(votes: Iterable<Vote>): OnlineVerdict[];   // fold a batch in, return its verdicts under the updated model
  reliability(agent: string): AgentReliability;     // current, evolving with every batch
  classPrior(): Record<string, number>;
  labels(): Label[];
  agents(): AgentId[];
  mass(): number;                                   // accumulated (possibly forgetting-decayed) item mass
}
```

`update` applies forgetting (if configured), runs a warm-started EM step over the batch, commits the batch's soft-count contribution to the running sufficient statistics, and returns each batch item's verdict. This is online (incremental) EM specialized to Dawid-Skene; it is not equal to a from-scratch batch fit unless one iterated batch sees all the votes.

### 2.3 Votes, results, and the report

```ts
interface Vote { readonly item: string; readonly agent: string; readonly label: string; }

type ConsensusSource = "fitted" | "majority";

interface ConsensusResult {
  readonly item: ItemId;
  readonly label: Label;                                 // the consensus (maximum-a-posteriori) label
  readonly confidence: number;                           // posterior probability of the winning label, in (0, 1]
  readonly distribution: Readonly<Record<string, number>>; // the full posterior over labels, summing to 1
  readonly votes: number;                                // how many votes were cast on this item
  readonly agreement: number;                            // the raw fraction of votes on the consensus label
  readonly source: ConsensusSource;
}

interface AgentReliability {
  readonly agent: AgentId;
  readonly labels: Label[];
  readonly confusionMatrix: number[][];                  // K x K; row c is P(vote k | true label c); diagonal is reliability
  readonly accuracy: number;                             // class-prior-weighted accuracy, in [0, 1]
  readonly perClassAccuracy: Record<string, number>;     // the confusion-matrix diagonal, by true label
  readonly observations: number;                         // how many votes this agent cast
}

interface ConsensusReport {
  readonly labels: Label[];
  readonly classPrior: Record<string, number>;           // inferred prevalence of each label, summing to 1
  readonly items: ConsensusResult[];
  readonly agents: AgentReliability[];
  readonly logLikelihood: number;                        // the marginal observed-data log-likelihood at convergence
  readonly iterations: number;
  readonly converged: boolean;
}

interface ConsensusSnapshot { readonly labels: Label[]; readonly votes: Vote[]; }
```

`AgentId`, `ItemId`, and `Label` are branded strings; `agentId`, `itemId`, and `label` (from `./vote`) are their guards.

### 2.4 Error model

A single error type carries a stable, machine-readable code. Callers branch on `error.code`, never on message text.

```
Error
 └─ BayesConsensusError  { code: BayesConsensusErrorCode }
```

| Code | Raised when |
|---|---|
| `INVALID_CONFIG` | A malformed option (non-integer maxIterations, non-positive tolerance, duplicate or empty labels, unknown mode) |
| `INVALID_AGENT` | An agent id that is not a non-empty string, or a query for an agent that cast no votes |
| `INVALID_ITEM` | An item id that is not a non-empty string, or a query for an item with no votes |
| `INVALID_LABEL` | A label that is not a non-empty string, or one outside the configured label space |
| `INVALID_VOTE` | A malformed vote, or an empty vote set passed to the fit |
| `INVALID_STATE` | An operation invalid for the current model state (for example, indexing an empty vote set) |
| `INVALID_SNAPSHOT` | A malformed snapshot or audit-chain file |
| `NUMERIC` | A numeric domain error or a non-finite intermediate quantity |

### 2.5 Audit events

Each entry has `index`, an optional `timestamp`, a `payload`, a `previousHash`, and a `hash`. `AuditChain.append(payload, meta?)` chains a SHA-256 hash over the canonicalized record; `toArray()` returns the entries in order; `verifyChain(entries)` recomputes the chain and returns `{ valid, brokenAt? }`, the index of the first broken entry when invalid. `GENESIS_HASH` is the 64-zero hash preceding the first entry. The seal is an integrity seal, not a digital signature: it proves a log was not altered after sealing, not who produced it. The log is tamper-evident, meaning alteration is detectable, not unalterable.

---

## 3. Architecture

```
+-------------------------------------------------+
| Caller code                                     |
| const jury = new ConsensusModel({...})          |
| jury.observe('item', 'agent', 'label')          |
| const verdict = jury.consensus('item')          |
+-----------------------+-------------------------+
                        | votes (item, agent, label)
                        v
+-------------------------------------------------+
| ConsensusModel facade (consensus)               |
| - vote collector + dense index (vote)           |
| - majority-vote baseline + EM init (majority)   |
| - Dawid-Skene EM fit (dawidskene)               |
|   - E-step in log-space, log-sum-exp normalize  |
|   - M-step: smoothed confusion + class prior    |
| - confusion-matrix primitives (confusion)       |
| - calibration measurement (calibration)         |
| - audit trail (audit)                           |
+-----------------------+-------------------------+
                        | ConsensusResult / AgentReliability / ConsensusReport
                        v
                  Caller continues
```

### 3.1 Inference, the Dawid-Skene EM core

Items i, agents j, classes c and k. Each agent holds a confusion matrix `theta_j[c,k] = P(agent j votes k | true label c)`, each row on the K-simplex, the diagonal being per-class reliability. A class prior gives label prevalence. The labels are initialized from the soft majority vote and the M-step is run first, both deterministic and chosen to avoid label switching. EM then alternates:

- **E-step (`eStep`)**, entirely in log-space. For each item, the log posterior over true labels is the log class prior plus the sum over observed votes of `count * log theta`, normalized per item by log-sum-exp, so raw probabilities are never multiplied. The result is the soft labels; the argmax is the consensus and its posterior probability is the calibrated confidence. The marginal observed-data log-likelihood is accumulated as the convergence signal. In `hard` mode (Fast Dawid-Skene) the posterior collapses to a one-hot argmax.
- **M-step (`mStep`)**. Each agent's confusion matrix is the soft-count tally `sum_i T_ic * count_ijk`, row-normalized with a diagonal-favouring Dirichlet prior; the class prior is the smoothed mean of the soft labels.

EM stops when the change in marginal log-likelihood falls below `tolerance` or `maxIterations` is reached. Smoothing is always on (`diagonalDirichletPrior`), and probabilities are clamped away from zero before any log, so a zero probability never appears.

### 3.2 The vote index

`./vote` brands the raw `(item, agent, label)` strings and accumulates them in a `VoteSet`. An agent may vote more than once on an item, and need not vote on every item. `VoteSet.index()` builds the dense `IndexedVotes` form EM consumes: a fixed label space, the agent and item sets, and per-item sparse vote-count vectors. Missing votes are first-class: the index sums only over the votes actually cast and never imputes or pads.

### 3.3 Confusion-matrix primitives

`./confusion` builds and normalizes the per-agent matrices. `diagonalDirichletPrior(k, diagonalPrior)` is the smoothing prior `beta = 1 + (c === k ? lambda : 0)`. `normalizeConfusion` row-normalizes soft counts plus the prior; `logConfusion` is the clamped log form; `diagonal` reads per-class accuracy; `weightedAccuracy` collapses a matrix to a class-prior-weighted scalar.

### 3.4 Majority baseline

`./majority` provides `majorityVote` (plurality, ties broken toward the lexicographically smaller label, deterministic), `weightedVote`, and `initialSoftLabels` (the normalized per-item vote totals used to seed EM). It is both the free baseline the benchmark compares against and the EM initializer.

### 3.5 Calibration

`./calibration` MEASURES quality rather than asserting it. `simulateConsensus` draws a fleet of given reliability and a known truth and emits votes. `measureCalibration` fits Dawid-Skene and majority to that simulation and returns the accuracy of each against the truth, the Brier score of the Dawid-Skene posterior, and reliability bins (`accuracyAgainstTruth`, `brierScore`, `reliabilityBins` are the underlying metrics). The simulation is seeded by `mulberry32` for reproducibility.

### 3.6 Adapter

`./adapter` exposes BayesConsensus as a framework-agnostic tool. `describeTool` returns a descriptor (name `bayes_consensus`, description, JSON Schema) matching what MCP servers and tool-calling APIs expect. `parseConsensusInput` defensively parses model-supplied input into votes and options, raising typed errors on malformed input. `runTool` builds the model and returns one item's result (when a `query` is given) or the full report. `bayesConsensusTool.handler` wraps `runTool` and makes the output JSON-safe via `toJsonSafe`. The adapter accepts only votes, never any other agent state.

### 3.7 Audit trail

`AuditChain` records consensus verdicts and decisions append-only. `append` chains a SHA-256 hash over the canonicalized record via the Web Crypto API; `verifyChain` recomputes and reports the first broken entry. Canonical JSON serialization (key-sorted, non-finite mapped to null) makes the chain reproducible across runtimes. The log is tamper-evident: any alteration of a past entry, or a broken link, is detected. It is not unalterable storage and not a signature.

---

## 4. Operational SLOs

The library is small; targets here are runtime characteristics, not service SLOs.

| Target | Budget |
|---|---|
| Runtime dependencies (required) | 0 |
| ESM core bundle (`dist/index.js`) | <= 9 KB brotli |
| Per-vote record | O(1) amortized into the vote index |
| Dawid-Skene fit | O(iterations * votes * K) over the sparse vote index |
| Per-item verdict | O(K) read from the cached fit |
| Engines | Node >= 20.0.0 |
| Node-free core | the audit seal uses Web Crypto, not node:crypto |

Bundle budgets are enforced by `size-limit` in CI.

---

## 5. Stability promise

### 5.1 What counts as the public API

For 1.0.0 onward:

- Every name exported from the root and from each subpath export.
- Every type, interface, class shape, function signature, and discriminated-union variant reachable from those exports.
- The shape of `DawidSkeneOptions`, `ConsensusResult`, `AgentReliability`, `ConsensusReport`, `ConsensusSnapshot`, `MajorityResult`, `CalibrationResult`, and every audit type.
- The CLI flags and subcommands of `bayesconsensus` and its exit codes.
- The JSON schema of a model snapshot and of an audit chain.

Not part of the public API:

- Anything inside `src/` that is not re-exported from a public entry point.
- The internal numerics constants of the math helpers.
- The format of any debug output.

### 5.2 SemVer policy

| Change | Bump |
|---|---|
| Bug fix, internal refactor, doc-only | patch (`1.0.0 -> 1.0.1`) |
| New export, new optional field, new entry point | minor (`1.0.0 -> 1.1.0`) |
| Renaming/removing an export, signature change, snapshot schema change, CLI flag removal | major (`1.0.0 -> 2.0.0`) |

### 5.3 Deprecation policy

Breaking a public API requires:

1. **Announce** the deprecation in a minor release of the current major: add `@deprecated` JSDoc on the export.
2. **Ship** the deprecated API for at least one further minor of the same major. Consumers must always have a non-deprecated path.
3. **Remove** only in the next major release, accompanied by a `MIGRATING.md` with a migration recipe.

Security-driven exceptions ship in the next patch across all supported majors with a `### Security` CHANGELOG entry.

### 5.4 License and provenance invariants

- License stays Apache-2.0 within a major.
- `NOTICE` is preserved verbatim in the tarball.
- Every release is published with `--provenance` (SLSA attestation by GitHub Actions). Consumers can verify via `npm view @takk/bayesconsensus@<version> --json | jq .dist.attestations`.

---

## 6. CLI

The `bayesconsensus` binary exposes four subcommands. Each reads a votes file (JSON array of `{ item, agent, label }`, or CSV with `item,agent,label` columns) or an audit-chain file.

### 6.1 `aggregate <votes.json>`

Fits the model and prints every item's consensus verdict and the inferred class prior.

### 6.2 `consensus <votes.json> <item>`

Prints one item's consensus label, confidence, and full posterior.

### 6.3 `reliability <votes.json>`

Prints each agent's learned accuracy and confusion matrix.

### 6.4 `audit-verify <chain.json>`

Verifies a sealed audit chain.

### 6.5 Flags

| Flag | Meaning |
|---|---|
| `--labels <a,b,c>` | Fixed label space (otherwise discovered from the votes) |
| `--mode <soft\|hard>` | Inference mode (default `soft`) |
| `--diagonal-prior <n>` | Diagonal Dirichlet pseudocount (default 1) |
| `--json` | Print machine-readable JSON |
| `--help`, `-h` | Show help |
| `--version`, `-v` | Show the version |

### 6.6 Exit codes

| Code | Meaning |
|---|---|
| `0` | Success |
| `2` | Usage or input error |
| `20` | A broken audit chain |

---

## 7. Runtime expectations

- BayesConsensus is a library; it does not call out to any service at import time and makes no outbound network calls of its own. The adapter and the CLI act only on the votes you bring them.
- Every fit and every verdict is synchronous and deterministic for given inputs. The only asynchronous surfaces are the audit seal and verify, which await the Web Crypto digest, and the calibration measurement, which runs a seeded simulation.
- Dawid-Skene is an expectation-maximization point estimate; it converges to a local optimum of the marginal likelihood, made deterministic here by the majority-vote initialization.
- The model assumes conditionally-independent agent errors. Voters that share training data make correlated mistakes, violating that assumption; favour diverse voters and read the calibration output.
- Calibration is measured by simulation, not assumed; accuracy and Brier near their ideal values are empirical results of the model under the simulated regime.

---

## 8. Test surface

- Unit tests for every module: the math helpers (clamp, safe log, log-sum-exp, softmax, argmax), the seeded RNG, canonical JSON, the vote collector and index, the confusion-matrix primitives, the majority baseline, the Dawid-Skene EM core (true-label and reliability recovery, a confident unanimous verdict, hard mode, a non-decreasing log-likelihood across an EM sweep, empty-set and invalid-config rejection), the `ConsensusModel` facade (calibrated verdict, per-agent reliability, the aggregate report, lazy fit, snapshot round-trip, invalid-item and invalid-agent errors), calibration (Dawid-Skene at least as accurate as majority under heterogeneous reliability, Brier, bins), the diversity diagnostic (near-full diversity for an independent fleet, a flagged correlated fleet with shrunk effective voters, the documented unanimous-fleet limit, distribution tempering), the streaming `OnlineConsensus` (batch-equivalence under one iterated batch, incremental convergence, forgetting-driven adaptation), the audit chain (known digest, tamper and broken-link detection, sealed timestamp), the adapter, the JSON and CSV loaders, and the CLI run loop with its exit codes.
- An adversarial hardening suite: degenerate inputs (a single agent, total disagreement, a 12-label space, `maxIterations` of 1), numerical stability under thousands of votes on one item, bit-identical determinism and snapshot round-trips, and the verdict and confusion-matrix invariants plus the non-decreasing log-likelihood over twenty random scenarios.
- A distribution smoke test that exercises the compiled ESM and CJS artifacts and spawns the compiled CLI as a single Node process.
- A value benchmark and runnable examples that import the compiled `dist` and produce every number from real execution.

Coverage thresholds enforced via `vitest.config.ts`: `lines >= 80`, `functions >= 80`, `statements >= 80`, `branches >= 80`.

---

## 9. Non-goals (in 1.0)

- Natively correcting for correlated agent errors (the 1.0 model assumes conditional independence, the classic Dawid-Skene assumption; it ships a diversity diagnostic that measures the violation and a confidence discount, but a model that corrects for correlated errors during inference is a separate effort).
- Continuous or ordinal labels (the 1.0 model aggregates discrete categorical labels; ordinal and continuous targets are planned).
- Active learning or item selection (the 1.0 model aggregates the votes you bring it; choosing which item to label next is out of scope).
- Feature-conditioned or hierarchical reliability (the 1.0 confusion matrix is per-agent and global across items).
- Full-Bayes posteriors over the confusion matrices via MCMC (the 1.0 fit is an EM point estimate).
- A transport layer for distributing votes between processes (the library computes on the votes you bring it).
- Signed and timestamped audit seals (the current seal is integrity-only).

---

**Owner:** David C Cavalcante, davcavalcante@proton.me, Takk Innovate Studio, https://takk.ag
**Repository:** github.com/davccavalcante/bayesconsensus

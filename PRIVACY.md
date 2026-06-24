# Privacy Notice, BayesConsensus

This notice describes what data `@takk/bayesconsensus` processes when you install
and run it. BayesConsensus is an npm library and CLI that runs entirely inside
your own process and infrastructure. The author (David C Cavalcante) hosts no
service, sees no traffic, and collects no telemetry.

Last updated: **2026-06-24**.

---

## 1. What BayesConsensus is, and isn't

BayesConsensus is a library you install and run in your own environment. There is
**no BayesConsensus cloud**, no account, no sign-up. The author does not host any
endpoint that your installation talks to. BayesConsensus makes **no outbound
network calls of its own**: it fits the Dawid-Skene model over the votes you bring
it and returns a consensus label per item with a calibrated confidence and a
per-agent reliability estimate, all in your process. The only thing it ever sees
is the votes you feed it: triples of `(item, agent, label)`, never any other agent
state.

---

## 2. Data BayesConsensus processes (in your process)

### 2.1 Votes (in memory)

You call `model.observe(item, agent, label)`, or a loader does it for you. For each
vote BayesConsensus holds in process memory only the item identifier, the agent
identifier, and the label you supply, all strings you choose. It never holds, and
never sees, the underlying artefact an item refers to, the prompt or model behind
an agent, or anything else about how a vote was produced. The identifiers are
strings you supply; BayesConsensus does not interpret them.

### 2.2 In-memory state (default)

By default this state lives only in process memory and is discarded on exit. It
can be exported as a portable JSON snapshot with `snapshot()` and restored with
`fromSnapshot()`, entirely under your control. A snapshot contains only the label
space and the votes you recorded.

### 2.3 File loaders (only if you use the node entry)

If you use the loaders from `@takk/bayesconsensus/node`, BayesConsensus reads the
JSON or CSV vote files you point it at. It does not write data to disk, and the
files it reads hold only votes (item, agent, label).

**No secrets, no raw artefacts.** The records BayesConsensus processes contain only
the identifiers and labels you chose. No API keys, no prompts, no model weights, no
end-user records are involved at any point, because BayesConsensus never sees them.

A votes file reveals operational metadata (which items you judged, which agents
voted, and how they voted). If your identifiers themselves encode anything
sensitive, that is your choice and your responsibility. Treat the file according to
your own threat model; a typical project simply adds it to `.gitignore`.

### 2.4 Audit log (only if you enable it)

If you record verdicts in an `AuditChain` from `@takk/bayesconsensus/audit`, each
consensus verdict or decision is appended to a tamper-evident, hash-chained log.
The payload carries only what you pass it. Do not place secrets or personal data in
any value you log. The log can be sealed and verified locally; it is never
transmitted anywhere.

---

## 3. Data BayesConsensus does NOT collect

- **No telemetry to the author.** BayesConsensus makes zero outbound network calls
  to the author's infrastructure. Nothing leaves your process.
- **No raw artefacts.** Only votes (item, agent, label) ever enter the library; the
  prompts, models, or content behind them stay outside it.
- **No analytics.** No usage statistics, no error reporting, no fingerprinting.
- **No third-party SDK that phones home.** BayesConsensus has zero required runtime
  dependencies. Every `@takk` sibling is an optional peer you install explicitly.

---

## 4. GDPR, LGPD, and EU AI Act posture

BayesConsensus processes item identifiers, agent identifiers, and labels, not
end-user personal data. The votes you feed it are **your** data under **your**
control, and the library never persists or receives anything beyond the votes you
record. Holding only identifiers and labels, never the underlying artefacts, is
data minimisation **by construction**.

For operators in scope of **GDPR**, **LGPD**, or the **EU AI Act**:

- **Minimisation**: BayesConsensus holds only item identifiers, agent identifiers,
  and labels, never the artefacts they refer to.
- **Transparency**: the per-agent reliability estimate and the full posterior over
  labels are inspectable outputs, so a verdict can be explained.
- **Right to erasure**: discard the in-memory state or delete the votes file to
  remove all retained state.
- **Portability**: a snapshot is plain JSON and portable by construction.

If you choose identifiers that contain personal data, that flow is governed by your
own privacy program, not by BayesConsensus.

---

## 5. Security disclosure

See [`SECURITY.md`](./SECURITY.md) for vulnerability reports and the threat
model. The author can be reached at **davcavalcante@proton.me** (preferred) or
**say@takk.ag** (Takk relay) with the `[SECURITY]` prefix.

---

## 6. Children

BayesConsensus is developer infrastructure with no user-facing surface and no
features directed at children. It is not intended for direct use by children
under 13.

---

## 7. Changes to this notice

This file is versioned in git alongside the code. Material changes are announced
in [`CHANGELOG.md`](./CHANGELOG.md) and in the next release notes on GitHub.

---

## 8. Contact

- General (author): **davcavalcante@proton.me**
- Takk relay: **say@takk.ag**
- LinkedIn: <https://linkedin.com/in/hellodav>
- Security: **davcavalcante@proton.me** (or **say@takk.ag**) with the
  `[SECURITY]` prefix (see [`SECURITY.md`](./SECURITY.md)).

// Audit trail: every consensus decision sealed into a tamper-evident hash chain.
//
// When a non-human entity resolves disagreement on your behalf, you need to prove later what it decided and
// that the record was not edited. Each decision is appended to an audit chain where every entry carries the
// SHA-256 hash of the previous one, so any change to any past entry breaks the chain at exactly that point.
// The hashing uses Web Crypto, so the chain verifies the same in Node and at the edge.
//
// Run against the built artifact: node examples/audit-trail.mjs

import { AuditChain, ConsensusModel, verifyChain } from "../dist/index.js";

const votes = [
  { item: "claim-1", agent: "model-a", label: "true" },
  { item: "claim-1", agent: "model-b", label: "true" },
  { item: "claim-1", agent: "model-c", label: "false" },
  { item: "claim-2", agent: "model-a", label: "false" },
  { item: "claim-2", agent: "model-b", label: "false" },
  { item: "claim-2", agent: "model-c", label: "false" },
];

const model = new ConsensusModel({ labels: ["true", "false"] }).observeVotes(votes);

const chain = new AuditChain();
for (const item of model.items()) {
  const result = model.consensus(item);
  await chain.append({
    item: result.item,
    label: result.label,
    confidence: Number(result.confidence.toFixed(4)),
    votes: result.votes,
  });
}

console.log("BayesConsensus audit trail");
console.log("==========================");
for (const entry of chain.toArray()) {
  console.log(`#${entry.index} ${entry.payload.item} -> ${entry.payload.label}  hash ${entry.hash.slice(0, 12)}...`);
}

const intact = await verifyChain(chain.toArray());
console.log(`chain verification: ${intact.valid ? "valid" : `BROKEN at #${intact.brokenAt}`}`);

// Tamper with a sealed decision and watch the chain reject it.
const tampered = chain.toArray();
tampered[0] = { ...tampered[0], payload: { ...tampered[0].payload, label: "false" } };
const afterTamper = await verifyChain(tampered);
console.log(`after editing entry #0: ${afterTamper.valid ? "valid" : `BROKEN at #${afterTamper.brokenAt}`}`);

'use strict';
/**
 * WS-T001 — Independent water / sediment conservation oracle.
 * Zero dependencies, Node >= 18. This is a SOURCE-ADAPTER contract, not a patch
 * to World Studio. Adapt real engine snapshots to the documented schema first.
 * Internal transfer amounts are nonnegative and point from -> to; signed external
 * amounts are positive for material entering the modeled domain.
 */

function kahanSum(values) {
  let sum = 0;
  let compensation = 0;
  for (const value of values) {
    const y = value - compensation;
    const t = sum + y;
    compensation = (t - sum) - y;
    sum = t;
  }
  return sum;
}
function finite(value) { return typeof value === 'number' && Number.isFinite(value); }

function checkConservation({ before, after, external = [], internalTransfers = [], tolerance = {} }) {
  const issues = [];
  const absTol = tolerance.absolute ?? 1e-6;
  const relTol = tolerance.relative ?? 1e-10;
  if (!finite(absTol) || absTol < 0 || !finite(relTol) || relTol < 0) {
    throw new TypeError('Tolerance must be finite and nonnegative');
  }
  const fields = ['waterM3', 'sedimentKg'];
  const addIssue = (code, detail) => issues.push({ code, detail });
  const parseCells = (snapshot, tag) => {
    if (!Array.isArray(snapshot?.cells)) throw new TypeError(`${tag}.cells must be an array`);
    const result = new Map();
    for (const c of snapshot.cells) {
      if (c == null || !['string','number'].includes(typeof c.id)) {
        addIssue('INVALID_ID', tag); continue;
      }
      const id = String(c.id);
      if (result.has(id)) { addIssue('DUPLICATE_ID', `${tag}:${id}`); continue; }
      for (const field of fields) {
        if (!finite(c[field])) addIssue('NON_FINITE', `${tag}:${id}:${field}`);
        else if (c[field] < 0) addIssue('NEGATIVE_STOCK', `${tag}:${id}:${field}`);
      }
      result.set(id,c);
    }
    return result;
  };
  const left = parseCells(before,'before');
  const right = parseCells(after,'after');
  for (const id of left.keys()) if (!right.has(id)) addIssue('MISSING_AFTER_CELL',id);
  for (const id of right.keys()) if (!left.has(id)) addIssue('UNEXPECTED_AFTER_CELL',id);
  if (!Array.isArray(external) || !Array.isArray(internalTransfers)) {
    throw new TypeError('external and internalTransfers must be arrays');
  }

  // Incoming/outgoing terms are accumulated before evaluating each cell.
  const inOut = new Map([...left.keys()].map(id => [id,{waterM3:[],sedimentKg:[]}]));
  for (const [index, t] of internalTransfers.entries()) {
    const from = String(t?.fromId);
    const to = String(t?.toId);
    if (!left.has(from) || !left.has(to) || from === to) {
      addIssue('INVALID_TRANSFER_ENDPOINT',String(index)); continue;
    }
    for (const field of fields) {
      const amount = t[field];
      if (!finite(amount) || amount < 0) { addIssue('INVALID_TRANSFER',`${index}:${field}`); continue; }
      inOut.get(from)[field].push(-amount);
      inOut.get(to)[field].push(amount);
    }
  }
  const externalSum = { waterM3:[], sedimentKg:[] };
  for (const [index, e] of external.entries()) {
    const id = String(e?.cellId);
    if (!left.has(id)) { addIssue('INVALID_EXTERNAL_ENDPOINT',String(index)); continue; }
    for (const field of fields) {
      const amount = e[field];
      if (!finite(amount)) { addIssue('INVALID_EXTERNAL',`${index}:${field}`); continue; }
      inOut.get(id)[field].push(amount);
      externalSum[field].push(amount);
    }
  }
  const limits = (a,b,term) => Math.max(absTol,relTol*Math.max(1,Math.abs(a),Math.abs(b),Math.abs(term)));
  const diagnostics = {};
  for (const field of fields) {
    const totalBefore = kahanSum([...left.values()].map(c=>c[field]));
    const totalAfter = kahanSum([...right.values()].map(c=>c[field]));
    const netExternal = kahanSum(externalSum[field]);
    const residual = (totalAfter-totalBefore)-netExternal;
    const bound = limits(totalBefore,totalAfter,netExternal);
    diagnostics[field] = { totalBefore, totalAfter, netExternal, residual, bound };
    if (finite(residual) && Math.abs(residual)>bound) addIssue('GLOBAL_CONSERVATION',`${field}:${residual}`);
    for (const [id,c] of left) {
      if (!right.has(id) || !inOut.has(id)) continue;
      const n = right.get(id);
      const expectedDelta = kahanSum(inOut.get(id)[field]);
      const actualDelta = n[field]-c[field];
      const error = actualDelta-expectedDelta;
      if (finite(error) && Math.abs(error)>limits(c[field],n[field],expectedDelta)) {
        addIssue('CELL_CONSERVATION',`${id}:${field}:${error}`);
      }
    }
  }
  return { ok:issues.length===0, issues, diagnostics, cellCount:left.size };
}
export {checkConservation};

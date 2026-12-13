// Same bounded update is used in native decisions and separate pre-registered heldout tasks.
export const initial=()=>({n:0,p:.5,q:0,last:0});
export function update(old,accepted,reward,revision){
 if(typeof accepted!=='boolean'||!Number.isFinite(reward)||Math.abs(reward)>2||!Number.isSafeInteger(revision)||revision<0)throw Error('P10_UPDATE');
 const alpha=.20;
 return {n:old.n+1,p:old.p+alpha*(Number(accepted)-old.p),q:old.q+alpha*(reward-old.q),last:revision};
}
export function scoreBias(p,q){return Math.max(-.25,Math.min(.25,.35*(p-.5)+.08*q))}
export function pickProbe(options,counts){return [...options].sort((a,b)=>(counts[a.kind]??0)-(counts[b.kind]??0)||b.score-a.score||(a.kind<b.kind?-1:a.kind>b.kind?1:0))[0]?.kind??null}

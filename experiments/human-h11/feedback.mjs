// H-only synthetic yield-channel interventions. No environmental pool, work, or learning is disabled.
export const MODES=['full','no-tech','no-env','neither'];
export function initFeedback(e,mode){if(!MODES.includes(mode)||e.life.revision!==0||e.civil.h11Feedback!==undefined)throw Error('H11_FEEDBACK_OPENING');if(mode!=='full')e.civil.h11Feedback={mode};return e;}
export function validateFeedback(e){const h=e.civil.h11Feedback;if(h!==undefined&&(!h||Object.keys(h).join(',')!=='mode'||!MODES.slice(1).includes(h.mode)))throw Error('H11_FEEDBACK_MODE');return e;}
export function feedback(e){const c=e.civil,z=c.zones[0],mode=c.h11Feedback?.mode??'full',technology=1+z.knowledge*.25,erosion=1-z.erosion*.4,pollution=1-Math.min(.75,c.pollutionKgC*.1);
 const appliedTechnology=['no-tech','neither'].includes(mode)?1:technology,appliedErosion=['no-env','neither'].includes(mode)?1:erosion,appliedPollution=['no-env','neither'].includes(mode)?1:pollution;
 return {mode,technology,erosion,pollution,appliedTechnology,appliedErosion,appliedPollution,yieldFactor:Math.max(.1,appliedTechnology*appliedErosion*appliedPollution),knowledge:c.zones.map(x=>x.knowledge),erosionIndex:z.erosion,pollutionKgC:c.pollutionKgC,soilKgC:e.soil,harvestKgC:e.counts.harvestKgC,learning:c.zones.map(x=>x.learning),infoSent:c.infoSent,cleanedKgC:c.cleanedKgC};
}

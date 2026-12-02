// FAO56 daily reference grass ET0; mm/day, MJ/m2/day, C, kPa, m/s.
// Daily UTC aggregation for comparison with existing forcing; not measured actual ET.
export const saturation=T=>.6108*Math.exp(17.27*T/(T+237.3));
export const wind2=u=>u*4.87/Math.log(67.8*1.5-5.42);
export function pm({lo,hi,ea,rs,u2,ra,z}){
 if(![lo,hi,ea,rs,u2,ra,z].every(Number.isFinite)||lo>hi||lo< -50||hi>65||ea<0||rs<0||u2<0||ra<=0||z< -500||z>5000)throw Error('PM_INPUT');
 const T=(lo+hi)/2,es=(saturation(lo)+saturation(hi))/2,delta=4098*saturation(T)/(T+237.3)**2;
 const pressure=101.3*((293-.0065*z)/293)**5.26,gamma=.000665*pressure;
 const rso=(.75+2e-5*z)*ra,ratio=Math.max(.3,Math.min(1,rs/rso));
 const rnl=4.903e-9*((hi+273.16)**4+(lo+273.16)**4)/2*(.34-.14*Math.sqrt(ea))*(1.35*ratio-.35);
 const rn=.77*rs-rnl,deficit=Math.max(0,es-ea);
 const et0=Math.max(0,(.408*delta*rn+gamma*900/(T+273)*u2*deficit)/(delta+gamma*(1+.34*u2)));
 return {et0,rn,rnl,ratio,rawRatio:rs/rso,ea,es,deficit,pressure,u2};
}

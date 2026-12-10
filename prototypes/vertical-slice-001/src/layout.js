export const bounds = (minX, minZ, maxX, maxZ) => ({minX,minZ,maxX,maxZ});
export const SURFACE_REGIONS=[
  bounds(-8.76,-5.41,2.19,3.88),
  bounds(1.81,-18,7.55,3.88),
  bounds(7.3,-18,15.31,-14.25),
];
export const TUNNEL_REGIONS=[
  bounds(3.2,-20.5,6.31,-8),
  bounds(6.10,-18.05,13.4,-15),
];
// Each tuple uses the centre of a segment, followed by length and orientation.
export const TUNNEL_WALLS=[
  [3.20,-17.42,6.16,true],[3.20,-11.17,6.34,true],
  [6.30,-19.27,2.46,true],[6.30,-11.50,7,true],
  [4.75,-20.50,3.10,false],[4.75,-8,3.10,false],
  [9.85,-18.05,7.10,false],[9.85,-15.0,7.10,false],
  [13.40,-16.525,3.05,true],
];
export const SURFACE_GATE=bounds(2.13,-5.26,7.39,-5.08);
export const TUNNEL_GATE=bounds(3.20,-14.12,6.30,-13.88);
export const HATCHES={
  west:{surface:{x:4.75,z:-7.22,useX:4.75,useZ:-6.38},underbelly:{x:4.75,z:-8.62,useX:4.75,useZ:-9.48}},
  east:{surface:{x:13.02,z:-16.15,useX:12.16,useZ:-16.15},underbelly:{x:12.82,z:-16.54,useX:11.96,useZ:-16.54}},
};
export const floorGate=state=>state.floor==='underbelly'?TUNNEL_GATE:SURFACE_GATE;
export const gateIsOpen=state=>state.floor==='underbelly'?state.tunnelGate:state.gate;
export function areaName(state) {
  if(state.floor==='underbelly')return 'THE UNDERBELLY';
  return state.x < 2 ? 'THE WORKSHOP' : state.z < -11 ? 'SERVICE GALLERY' : 'HQ CORRIDOR';
}

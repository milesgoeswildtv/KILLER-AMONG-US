export const CAMERA_ELEVATION=30;
export const CAMERA_MAGNIFICATION=1.5;
export const CAMERA_COMPARISONS=Object.freeze([1,1.25,1.5,1.75,2]);

export function cameraBounds(aspect,magnification=CAMERA_MAGNIFICATION){
  const height=Math.max(6.3,12/aspect)/magnification;
  return {left:-height*aspect/2,right:height*aspect/2,top:height/2,bottom:-height/2};
}

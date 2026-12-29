export function bindCameraGesture(world, { enabled, button, sensitivity, rotate, aim }) {
  let gesture;
  const threshold = event => event.pointerType === 'touch' ? 9 : 5;
  function clear(event) {
    if (!gesture || event && event.pointerId !== gesture.id) return;
    const { id } = gesture;
    gesture = undefined;
    if (world.hasPointerCapture(id)) world.releasePointerCapture(id);
  }
  world.addEventListener('pointerdown', event => {
    if (!enabled() || gesture || event.pointerType !== 'touch' && ![Number(button()),2].includes(event.button)) return;
    if (event.pointerType !== 'touch' && event.button !== 0) event.preventDefault();
    gesture = { id:event.pointerId, x:event.clientX, y:event.clientY, last:event.clientX, dragged:false };
    world.setPointerCapture(event.pointerId);
  });
  world.addEventListener('pointermove', event => {
    if (!enabled()) return;
    if (!gesture) {
      if (event.pointerType !== 'touch') aim(event);
      return;
    }
    if (event.pointerId !== gesture.id) return;
    if (!gesture.dragged && Math.hypot(event.clientX-gesture.x,event.clientY-gesture.y)<threshold(event)) return;
    gesture.dragged = true;
    rotate((event.clientX-gesture.last)*sensitivity()*.006);
    gesture.last = event.clientX;
  });
  world.addEventListener('pointerup',event=>{
    if(gesture?.id!==event.pointerId)return;
    if(!gesture.dragged&&enabled())aim(event);
    clear(event);
  });
  for(const type of ['pointercancel','lostpointercapture'])world.addEventListener(type,clear);
  window.addEventListener('blur',()=>clear());
  return {clear};
}

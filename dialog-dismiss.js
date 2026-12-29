// 배경에서 누르고 배경에서 놓은 클릭만 Esc와 같은 취소 경로로 보낸다.
(() => {
  let pressed = null;
  function backdrop(event) {
    const dialog = event.target;
    if (!(dialog instanceof HTMLDialogElement) || !dialog.open) return null;
    const box = dialog.getBoundingClientRect();
    return event.clientX < box.left || event.clientX >= box.right ||
      event.clientY < box.top || event.clientY >= box.bottom ? dialog : null;
  }

  document.addEventListener('pointerdown', event => {
    pressed = event.isPrimary && event.button === 0 ? backdrop(event) : null;
  }, true);
  document.addEventListener('pointercancel', () => { pressed = null; }, true);
  document.addEventListener('click', event => {
    const start = pressed;
    pressed = null;
    const dialog = backdrop(event);
    if (!dialog) return;
    // 창 안에서 시작한 드래그와 기존 배경 클릭 처리의 중복 실행을 막는다.
    event.stopPropagation();
    if (dialog !== start || event.defaultPrevented) return;
    if (dialog.requestClose) dialog.requestClose();
    else if (dialog.dispatchEvent(new Event('cancel', {cancelable: true})) && dialog.open) dialog.close();
  }, true);
})();

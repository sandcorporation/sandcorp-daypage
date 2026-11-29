/**
 * Escape가 먼저 닫아야 할 것(창·메뉴·팝오버)이 열려 있는지. 여는 단추는 aria-expanded로 열림을 알리므로
 * 창 role이 없는 목록(글꼴 등)도 따로 적지 않고 여기에 걸린다. Escape로 닫히지 않는 펼침(글자 서식 줄)은
 * 여는 단추에 data-stays-on-escape를 달아 뺀다.
 */
export function hasOpenLayer(): boolean {
  return !!document.querySelector('[role="dialog"], [role="alertdialog"], [aria-expanded="true"]:not([data-stays-on-escape])')
}

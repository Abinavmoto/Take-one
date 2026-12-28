const paths = {
  link:'M9 15L15 9 M8 11L5 14A4 4 0 0 0 11 20L14 17 M10 7L13 4A4 4 0 0 1 19 10L16 13',
  ripple:'M3 5V19 M21 5V19 M5 12H10 M7 9L10 12L7 15 M19 12H14 M17 9L14 12L17 15',
  edit:'M3 5H15V10H3Z M18 5H21V10H18Z M3 14H7V19H3Z M10 14H21V19H10Z',
  cut:'M9 8L21 19 M9 16L21 5 M9 6A3 3 0 1 1 3 6A3 3 0 1 1 9 6 M9 18A3 3 0 1 1 3 18A3 3 0 1 1 9 18',
  color:'M17 8A5 5 0 1 1 7 8A5 5 0 1 1 17 8 M12 16A5 5 0 1 1 2 16A5 5 0 1 1 12 16 M22 16A5 5 0 1 1 12 16A5 5 0 1 1 22 16',
  wave:'M2 10V14 M6 6V18 M10 3V21 M14 8V16 M18 6V18 M22 10V14',
  film:'M3 3H21V21H3Z M7 3V21 M17 3V21 M3 8H7 M17 8H21 M3 16H7 M17 16H21 M7 12H17',
  books:'M3 4V20 M7 4V20 M11 4V20 M15 5L18 4L22 19L19 20Z',
  cc:'M2 5H22V19H2Z M10 10C5 6 5 18 10 14 M18 10C13 6 13 18 18 14',
  down:'M12 3V15 M7 10L12 15L17 10 M4 15V20H20V15',
  guides:'M3 9V3H9 M15 3H21V9 M21 15V21H15 M9 21H3V15 M9 12H15 M12 9V15',
  reset:'M4 10A8 8 0 1 1 5 16 M4 4V10H10',
  wide:'M2 6H22V18H2Z', tall:'M6 2H18V22H6Z',
  home:'M4 5V19 M19 5V19L8 12Z',end:'M20 5V19 M5 5V19L16 12Z',
  back:'M6 6V18 M17 6L10 12L17 18',next:'M18 6V18 M7 6L14 12L7 18',
  play:'M6 4L20 12L6 20Z',pause:'M6 4H10V20H6Z M14 4H18V20H14Z',
  loop:'M3 10V8Q3 5 6 5H19L16 2 M19 5L16 8 M21 14V16Q21 19 18 19H5L8 22 M5 19L8 16',
  tag:'M3 3H12L22 13L13 22L3 12Z M8 8H9',
  zoom:'M18 10A8 8 0 1 1 2 10A8 8 0 0 1 18 10 M16 16L22 22 M6 10H14 M10 6V14',
  eye:'M1 12Q12 -4 23 12Q12 28 1 12Z M15 12A3 3 0 1 1 9 12A3 3 0 0 1 15 12',
  hidden:'M3 3L21 21 M3 9L1 12Q7 20 14 19 M9 5Q17 4 23 12L20 16'
};
export function icon(name) {
  const fill = ['play','pause','home','end'].includes(name) ? 'currentColor':'none';
  return '<svg aria-hidden="true" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" fill="'+fill+'"><path d="'+paths[name]+'"/></svg>';
}
Object.assign(paths,{
  first:paths.home,prev:paths.back,media:paths.film,plus:'M5 12H19 M12 5V19',undo:'M4 11H15A5 5 0 0 1 15 21H10 M10 5L4 11L10 17',
  redo:'M20 11H9A5 5 0 0 0 9 21H14 M14 5L20 11L14 17',export:'M12 16V3 M6 9L12 3L18 9 M4 15V21H20V15',
  full:'M3 9V3H9 M15 3H21V9 M21 15V21H15 M9 21H3V15',sliders:'M4 4V10 M4 14V20 M12 4V14 M12 18V20 M20 4V6 M20 10V20 M1 12H7 M9 16H15 M17 8H23',
  x:'M5 5L19 19 M5 19L19 5',split:'M12 2V22 M9 6H3V18H9 M15 6H21V18H15',
  duplicate:'M7 7H21V21H7Z M3 17V3H17',trash:'M3 6H21 M8 6V3H16V6 M5 6L6 21H18L19 6 M10 10V17 M14 10V17',
  spark:'M10 4L12.5 10.5L19 13L12.5 15.5L10 22L7.5 15.5L1 13L7.5 10.5Z M19 1V8 M15.5 4.5H22.5',
  fit:'M3 4V20 M21 4V20 M6 12H18 M9 9L6 12L9 15 M15 9L18 12L15 15',
  sound:'M2 9H6L12 4V20L6 15H2Z M15 9Q18 12 15 15 M18 6Q24 12 18 18',
  mute:'M2 9H6L12 4V20L6 15H2Z M16 9L22 15 M16 15L22 9'
})
paths.upload=paths.export
export function icons(){
  for(const el of document.querySelectorAll('[data-icon]')){
    el.insertAdjacentHTML('afterbegin',icon(el.dataset.icon))
    if(!el.textContent.trim())el.setAttribute('aria-label',el.title)
  }
}

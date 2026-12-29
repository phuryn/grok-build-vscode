/* Count the text sizes a screen really renders. A screen can break its type scale while every rule
   looks fine alone: px beside em, or a second stylesheet.

   Paste it in the browser's console on the open screen, or run the file's text in Playwright:
       await page.evaluate(fs.readFileSync('<skill dir>/scripts/text_sizes.js', 'utf8'))

   It returns { sizes: [{ px, characters, where }], close: [[a, b]] }, the largest size first. `where`
   names the first element at that size, never its text, because a screen can show a key or someone's
   data. `close` holds neighbours less than 1 px apart, usually a mistake. It reads visible text and
   text fields in this page only: no iframes, shadow roots, images or SVG. It changes nothing.
*/
(() => {
  const found = new Map();
  // A form's fields hide its own members of the same name, such as closest, so call the prototype's.
  const call = (name, element, ...args) => Element.prototype[name].apply(element, args);
  const add = (element, characters) => {
    if (!characters) return;
    const box = call('getBoundingClientRect', element);
    if (box.width <= 1 || box.height <= 1) return; // text kept for screen readers only
    if (Element.prototype.checkVisibility && !call('checkVisibility', element, { opacityProperty: true, visibilityProperty: true })) return;
    const px = Math.round(parseFloat(getComputedStyle(element).fontSize) * 100) / 100;
    const where = element instanceof HTMLFormElement ? 'form' : [element.tagName.toLowerCase(), ...element.classList].slice(0, 4).join('.');
    const size = found.get(px) || { px, characters: 0, where };
    size.characters += characters;
    found.set(px, size);
  };
  const length = (text) => text.replace(/\s+/g, ' ').trim().length;
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const parent = walker.currentNode.parentElement;
    if (!call('closest', parent, 'svg, script, style, noscript, template, textarea, option')) add(parent, length(walker.currentNode.data));
  }
  const notText = ['hidden', 'password', 'checkbox', 'radio', 'range', 'color', 'file', 'image'];
  for (const field of document.querySelectorAll('input, textarea')) {
    if (!notText.includes(field.type)) add(field, length(field.value || field.placeholder || ''));
  }
  for (const list of document.querySelectorAll('select')) add(list, length(list.selectedOptions[0]?.label || ''));
  const sizes = [...found.values()].sort((a, b) => b.px - a.px);
  const close = [];
  for (let i = 1; i < sizes.length; i++) if (Math.round((sizes[i - 1].px - sizes[i].px) * 100) < 100) close.push([sizes[i - 1].px, sizes[i].px]);
  return { sizes, close };
})()

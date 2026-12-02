/*
 * dc-static.js: a tiny stand-in for the Claude Design runtime, so the exported
 * 949 Racing design pages work as plain local HTML (no login, no server).
 *
 * Supports what the pages use: {{path}} bindings in text and attributes,
 * <sc-for list="{{path}}" as="x">, onClick / onMouseEnter / onInput handlers,
 * <helmet> (moved into <head>), data-props defaults and this.setState().
 */
(function () {
  class DCLogic {
    constructor() { this.state = {}; this.props = {}; }
    setState(patch) { this.state = Object.assign({}, this.state, patch); scheduleRender(); }
  }
  window.DCLogic = DCLogic;

  let comp, template, root, queued = false;
  const EVENTS = { onclick: 'click', onmouseenter: 'mouseenter', onmouseleave: 'mouseleave', oninput: 'input' };

  function get(path, scope) {
    return path.trim().split('.').reduce((o, k) => (o == null ? undefined : o[k]), scope);
  }
  function interp(str, scope) {
    return str.replace(/\{\{\s*([^}]+?)\s*\}\}/g, (_, p) => {
      const v = get(p, scope);
      return v == null ? '' : String(v);
    });
  }

  // Build real nodes from the template node, for the given scope
  function build(node, scope, out) {
    if (node.nodeType === 3) { out.push(document.createTextNode(interp(node.nodeValue, scope))); return; }
    if (node.nodeType !== 1) return;
    const tag = node.tagName.toLowerCase();
    if (tag === 'sc-for') {
      const m = /\{\{\s*([^}]+?)\s*\}\}/.exec(node.getAttribute('list') || '');
      const list = (m && get(m[1], scope)) || [];
      const as = node.getAttribute('as') || 'item';
      list.forEach((item, i) => {
        const s = Object.create(scope); s[as] = item; s.$index = i;
        node.childNodes.forEach((c) => build(c, s, out));
      });
      return;
    }
    if (tag === 'sc-if') {
      const raw = node.getAttribute('value') || '';
      const m = /\{\{\s*([^}]+?)\s*\}\}/.exec(raw);
      const v = m ? get(m[1], scope) : raw;
      if (v && v !== 'false') node.childNodes.forEach((c) => build(c, scope, out));
      return;
    }
    const el = document.createElement(tag === 'svg' || node.namespaceURI === 'http://www.w3.org/2000/svg' ? tag : tag);
    let target = el;
    if (node.namespaceURI === 'http://www.w3.org/2000/svg') target = document.createElementNS('http://www.w3.org/2000/svg', node.tagName);
    for (const a of node.attributes) {
      const name = a.name.toLowerCase();
      if (EVENTS[name]) {
        const m = /\{\{\s*([^}]+?)\s*\}\}/.exec(a.value);
        const fn = m && get(m[1], scope);
        if (typeof fn === 'function') target['__on_' + EVENTS[name]] = fn;
        continue;
      }
      target.setAttribute(a.name, interp(a.value, scope));
    }
    const kids = [];
    (tag === 'template' ? node.content : node).childNodes.forEach((c) => build(c, scope, kids));
    kids.forEach((k) => target.appendChild(k));
    out.push(target);
  }

  // Minimal DOM morph: keeps playing videos and focus alive between renders
  function morph(from, to) {
    if (from.nodeType !== to.nodeType || from.nodeName !== to.nodeName) { from.replaceWith(to); return; }
    if (from.nodeType === 3) { if (from.nodeValue !== to.nodeValue) from.nodeValue = to.nodeValue; return; }
    for (const a of [...from.attributes]) if (!to.hasAttribute(a.name)) from.removeAttribute(a.name);
    for (const a of to.attributes) {
      if (from.getAttribute(a.name) !== a.value) {
        if (a.name === 'value' && from === document.activeElement) continue;
        from.setAttribute(a.name, a.value);
      }
    }
    Object.values(EVENTS).forEach((ev) => { from['__on_' + ev] = to['__on_' + ev]; });
    if (from.tagName === 'VIDEO') return; // never touch a playing video's sources
    const a = [...from.childNodes], b = [...to.childNodes];
    for (let i = 0; i < b.length; i++) {
      if (i < a.length) morph(a[i], b[i]); else from.appendChild(b[i]);
    }
    for (let i = b.length; i < a.length; i++) a[i].remove();
  }

  function render() {
    queued = false;
    const vals = comp.renderVals ? comp.renderVals() || {} : {};
    const out = [];
    template.content.childNodes.forEach((c) => build(c, vals, out));
    if (!root.firstChild) { out.forEach((n) => root.appendChild(n)); return; }
    const next = root.cloneNode(false);
    out.forEach((n) => next.appendChild(n));
    morph(root, next);
  }
  function scheduleRender() { if (!queued) { queued = true; setTimeout(render, 0); } }

  // Demo only: the 949 Racing logo always goes back to the page with all screens
  const LOGO = '95602e471b22eb93007b509ef5f0cf3d';
  document.addEventListener('click', (e) => {
    const img = e.target.closest && e.target.closest('img');
    if (img && (img.getAttribute('src') || '').includes(LOGO)) {
      e.preventDefault(); e.stopPropagation();
      location.href = 'index.html';
    }
  }, true);
  const logoStyle = document.createElement('style');
  logoStyle.textContent = 'img[src*="' + LOGO + '"]{cursor:pointer}';
  document.documentElement.appendChild(logoStyle);

  // One delegated listener per event type
  ['click', 'mouseenter', 'mouseleave', 'input'].forEach((ev) => {
    document.addEventListener(ev, (e) => {
      let n = e.target;
      if (ev === 'mouseenter' || ev === 'mouseleave') { if (n && n['__on_' + ev]) n['__on_' + ev](e); return; }
      while (n && n !== document) { if (n['__on_' + ev]) { n['__on_' + ev](e); return; } n = n.parentNode; }
    }, true);
  });

  document.addEventListener('DOMContentLoaded', () => {
    root = document.querySelector('x-dc');
    if (!root) return;
    root.style.display = 'block';
    const helmet = root.querySelector('helmet');
    if (helmet) { [...helmet.childNodes].forEach((n) => document.head.appendChild(n)); helmet.remove(); }
    const script = document.querySelector('script[data-dc-script]');
    let Component = class extends DCLogic {};
    let props = {};
    if (script) {
      try { Component = new Function('DCLogic', script.textContent + '\n;return Component;')(DCLogic); } catch (err) { console.error(err); }
      try {
        const spec = JSON.parse(script.getAttribute('data-props') || '{}');
        Object.keys(spec).forEach((k) => { if (k[0] !== '$' && spec[k] && 'default' in spec[k]) props[k] = spec[k].default; });
      } catch (err) { /* no props */ }
    }
    template = document.createElement('template');
    template.innerHTML = root.innerHTML;
    root.innerHTML = '';
    comp = new Component();
    comp.props = props;
    render();
    if (typeof comp.componentDidMount === 'function') comp.componentDidMount();
  });
})();

/**
 * Lightweight zero-dependency DOM JSX runtime for standalone Bun serving of apps/web.
 * Handles HTML and SVG namespaces properly and attaches events via addEventListener.
 */

export type JsxChild = Node | string | number | boolean | null | undefined | JsxChild[];

export interface JsxProps {
  [key: string]: unknown;
  children?: JsxChild;
}

export type JsxComponent<P extends JsxProps = JsxProps> = (props: P) => Node;

const SVG_NS = "http://www.w3.org/2000/svg";
const SVG_TAGS = new Set([
  "svg",
  "path",
  "line",
  "circle",
  "rect",
  "text",
  "g",
  "defs",
  "linearGradient",
  "stop",
  "polyline",
  "polygon",
  "title",
]);

export const Fragment = Symbol("Fragment");

function appendChildren(parent: Node, children: JsxChild[]): void {
  for (const child of children) {
    if (child === null || child === undefined || typeof child === "boolean") continue;
    if (Array.isArray(child)) {
      appendChildren(parent, child);
      continue;
    }
    if (child instanceof Node) {
      parent.appendChild(child);
      continue;
    }
    parent.appendChild(document.createTextNode(String(child)));
  }
}

function applyProp(el: Element, key: string, value: unknown, isSvg: boolean): void {
  if (key === "children" || value === undefined || value === null) return;

  if (key.startsWith("on") && typeof value === "function") {
    el.addEventListener(key.slice(2).toLowerCase(), value as EventListener);
    return;
  }

  if (key === "className") {
    el.setAttribute("class", String(value));
    return;
  }

  if (key === "style" && typeof value === "object" && !isSvg) {
    const htmlEl = el as HTMLElement;
    for (const [prop, propVal] of Object.entries(value as Record<string, string | number | undefined>)) {
      if (propVal !== undefined) {
        htmlEl.style.setProperty(prop.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`), String(propVal));
      }
    }
    return;
  }

  if (key === "value" && (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement)) {
    el.value = String(value);
    el.setAttribute("value", String(value));
    return;
  }

  if (key === "checked" || key === "disabled" || key === "selected") {
    const b = Boolean(value);
    if (key === "checked" && el instanceof HTMLInputElement) el.checked = b;
    if (key === "disabled" && (el instanceof HTMLInputElement || el instanceof HTMLButtonElement)) el.disabled = b;
    if (key === "selected" && el instanceof HTMLOptionElement) el.selected = b;
    if (b) el.setAttribute(key, "");
    else el.removeAttribute(key);
    return;
  }

  if (typeof value === "boolean") {
    if (value) el.setAttribute(key, "");
    else el.removeAttribute(key);
    return;
  }

  el.setAttribute(key, String(value));
}

export function h(
  tag: string | typeof Fragment | JsxComponent,
  props: JsxProps | null,
  ...children: JsxChild[]
): Node {
  const safeProps = props ?? {};
  if (tag === Fragment) {
    const frag = document.createDocumentFragment();
    appendChildren(frag, children.length > 0 ? children : safeProps.children !== undefined ? [safeProps.children] : []);
    return frag;
  }
  if (typeof tag === "function") {
    const p = children.length > 0 ? { ...safeProps, children } : safeProps;
    return tag(p);
  }
  const isSvg = SVG_TAGS.has(tag);
  const el = isSvg ? document.createElementNS(SVG_NS, tag) : document.createElement(tag);
  for (const [k, v] of Object.entries(safeProps)) {
    applyProp(el, k, v, isSvg);
  }
  appendChildren(el, children.length > 0 ? children : safeProps.children !== undefined ? [safeProps.children] : []);
  return el;
}

export function clearAndAppend(container: Element, node: Node): void {
  while (container.firstChild) container.removeChild(container.firstChild);
  container.appendChild(node);
}

declare global {
  namespace JSX {
    type Element = Node;
    interface ElementChildrenAttribute {
      children: unknown;
    }
    interface IntrinsicElements {
      [elemName: string]: Record<string, unknown>;
    }
  }
}

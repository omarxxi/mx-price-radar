/**
 * Zero-dependency, strict TypeScript DOM JSX runtime (HTML + SVG + Shadow DOM).
 * Uses createElement / createElementNS and addEventListener exclusively:
 * never calls innerHTML, eval, or inline event attributes (100% MV3 CSP safe).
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
    if (child === null || child === undefined || typeof child === "boolean") {
      continue;
    }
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
  if (key === "children" || value === undefined || value === null) {
    return;
  }

  if (key.startsWith("on") && typeof value === "function") {
    const eventName = key.slice(2).toLowerCase();
    el.addEventListener(eventName, value as EventListener);
    return;
  }

  if (key === "className") {
    el.setAttribute("class", String(value));
    return;
  }

  if (key === "style" && typeof value === "object" && !isSvg) {
    const styleObj = value as Record<string, string | number | undefined>;
    const htmlEl = el as HTMLElement;
    for (const [prop, propVal] of Object.entries(styleObj)) {
      if (propVal !== undefined) {
        htmlEl.style.setProperty(
          prop.replace(/[A-Z]/g, (ch) => `-${ch.toLowerCase()}`),
          String(propVal),
        );
      }
    }
    return;
  }

  if (key === "checked" || key === "disabled" || key === "selected") {
    const boolVal = Boolean(value);
    if (el instanceof HTMLInputElement || el instanceof HTMLButtonElement || el instanceof HTMLOptionElement) {
      if (key === "checked" && el instanceof HTMLInputElement) {
        el.checked = boolVal;
      } else if (key === "disabled" && (el instanceof HTMLInputElement || el instanceof HTMLButtonElement)) {
        el.disabled = boolVal;
      }
    }
    if (boolVal) {
      el.setAttribute(key, "");
    } else {
      el.removeAttribute(key);
    }
    return;
  }

  if (key === "value" && (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement)) {
    el.value = String(value);
    el.setAttribute("value", String(value));
    return;
  }

  if (typeof value === "boolean") {
    if (value) {
      el.setAttribute(key, "");
    } else {
      el.removeAttribute(key);
    }
    return;
  }

  el.setAttribute(key, String(value));
}

export function h(
  tag: string | typeof Fragment | JsxComponent,
  props: JsxProps | null,
  ...children: JsxChild[]
): Node {
  const safeProps: JsxProps = props ?? {};

  if (tag === Fragment) {
    const frag = document.createDocumentFragment();
    appendChildren(frag, children.length > 0 ? children : safeProps.children !== undefined ? [safeProps.children] : []);
    return frag;
  }

  if (typeof tag === "function") {
    const componentProps: JsxProps =
      children.length > 0 ? { ...safeProps, children } : safeProps;
    return tag(componentProps);
  }

  const isSvg = SVG_TAGS.has(tag);
  const el = isSvg
    ? document.createElementNS(SVG_NS, tag)
    : document.createElement(tag);

  for (const [key, value] of Object.entries(safeProps)) {
    applyProp(el, key, value, isSvg);
  }

  const effectiveChildren =
    children.length > 0
      ? children
      : safeProps.children !== undefined
        ? [safeProps.children]
        : [];
  appendChildren(el, effectiveChildren);
  return el;
}

export function clearAndAppend(container: Element | ShadowRoot, node: Node): void {
  while (container.firstChild) {
    container.removeChild(container.firstChild);
  }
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

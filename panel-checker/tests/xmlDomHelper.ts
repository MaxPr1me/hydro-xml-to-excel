// Zero-dependency XML 1.0 + Namespaces DOMParser helper for Node.js end-to-end Green Button tests.

interface XmlElementNode {
  tagName: string;
  localName: string;
  namespaceURI: string | null;
  attributes: Record<string, string>;
  children: XmlElementNode[];
  textParts: string[];
  readonly textContent: string;
  getAttribute(name: string): string | null;
  getElementsByTagNameNS(namespaceURI: string, localName: string): XmlElementNode[];
  querySelector(selector: string): XmlElementNode | null;
}

function decodeXmlEntities(text: string): string {
  return text
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function makeElement(
  tagName: string,
  localName: string,
  namespaceURI: string | null,
  attributes: Record<string, string>
): XmlElementNode {
  const node: XmlElementNode = {
    tagName,
    localName,
    namespaceURI,
    attributes,
    children: [],
    textParts: [],
    get textContent(): string {
      const parts: string[] = [];
      const collect = (el: XmlElementNode) => {
        if (el.textParts.length) parts.push(el.textParts.join(''));
        for (const child of el.children) collect(child);
      };
      collect(this);
      return parts.join('');
    },
    getAttribute(name: string): string | null {
      return Object.prototype.hasOwnProperty.call(this.attributes, name) ? this.attributes[name] : null;
    },
    getElementsByTagNameNS(ns: string, local: string): XmlElementNode[] {
      const matches: XmlElementNode[] = [];
      const visit = (el: XmlElementNode) => {
        for (const child of el.children) {
          if ((ns === '*' || child.namespaceURI === ns) && (local === '*' || child.localName === local)) {
            matches.push(child);
          }
          visit(child);
        }
      };
      visit(this);
      return matches;
    },
    querySelector(selector: string): XmlElementNode | null {
      const target = selector.trim();
      const visit = (el: XmlElementNode): XmlElementNode | null => {
        if (el.localName === target || el.tagName === target) return el;
        for (const child of el.children) {
          const found = visit(child);
          if (found) return found;
        }
        return null;
      };
      return visit(this);
    }
  };
  return node;
}

function makeParserErrorDoc(reason: string): XmlElementNode {
  const root = makeElement('#document', '#document', null, {});
  const err = makeElement('parsererror', 'parsererror', null, {});
  err.textParts.push(reason);
  root.children.push(err);
  return root;
}

function parseAttributes(raw: string): Record<string, string> | null {
  const attrs: Record<string, string> = {};
  const attrRe = /([A-Za-z_][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = attrRe.exec(raw)) !== null) {
    const gap = raw.slice(lastIndex, match.index);
    if (gap.trim().length > 0) {
      return null;
    }
    attrs[match[1]] = decodeXmlEntities(match[2] ?? match[3] ?? '');
    lastIndex = attrRe.lastIndex;
  }
  if (raw.slice(lastIndex).trim().length > 0) {
    return null;
  }
  return attrs;
}

function resolveName(qName: string, nsStack: Array<Record<string, string>>): { localName: string; ns: string | null } {
  const colonIdx = qName.indexOf(':');
  const current = nsStack[nsStack.length - 1];
  if (colonIdx >= 0) {
    const prefix = qName.slice(0, colonIdx);
    const localName = qName.slice(colonIdx + 1);
    return { localName, ns: current[prefix] ?? null };
  }
  return { localName: qName, ns: current[''] ?? null };
}

export function parseXmlToMiniDom(input: string): Document {
  const text = input.replace(/^\uFEFF/, '');
  const root = makeElement('#document', '#document', null, {});
  const stack: XmlElementNode[] = [root];
  const nsStack: Array<Record<string, string>> = [{ xml: 'http://www.w3.org/XML/1998/namespace' }];

  let pos = 0;
  const len = text.length;
  let rootElementCount = 0;

  while (pos < len) {
    const lt = text.indexOf('<', pos);
    if (lt < 0) {
      const trailing = text.slice(pos);
      if (stack.length > 1) {
        stack[stack.length - 1].textParts.push(decodeXmlEntities(trailing));
      } else if (trailing.trim().length > 0) {
        return makeParserErrorDoc('Unexpected trailing character data') as unknown as Document;
      }
      break;
    }
    if (lt > pos) {
      const chunk = text.slice(pos, lt);
      if (stack.length > 1) {
        stack[stack.length - 1].textParts.push(decodeXmlEntities(chunk));
      } else if (chunk.trim().length > 0) {
        return makeParserErrorDoc('Unexpected character data outside root element') as unknown as Document;
      }
    }

    if (text.startsWith('<!--', lt)) {
      const end = text.indexOf('-->', lt + 4);
      if (end < 0) return makeParserErrorDoc('Unterminated comment') as unknown as Document;
      pos = end + 3;
      continue;
    }
    if (text.startsWith('<![CDATA[', lt)) {
      const end = text.indexOf(']]>', lt + 9);
      if (end < 0) return makeParserErrorDoc('Unterminated CDATA') as unknown as Document;
      if (stack.length > 1) {
        stack[stack.length - 1].textParts.push(text.slice(lt + 9, end));
      }
      pos = end + 3;
      continue;
    }
    if (text.startsWith('<?', lt)) {
      const end = text.indexOf('?>', lt + 2);
      if (end < 0) return makeParserErrorDoc('Unterminated processing instruction') as unknown as Document;
      pos = end + 2;
      continue;
    }
    if (text.startsWith('</', lt)) {
      const gt = text.indexOf('>', lt + 2);
      if (gt < 0) return makeParserErrorDoc('Unterminated closing tag') as unknown as Document;
      const closeName = text.slice(lt + 2, gt).trim();
      const top = stack[stack.length - 1];
      if (stack.length <= 1 || top.tagName !== closeName) {
        return makeParserErrorDoc(`Mismatched closing tag </${closeName}>`) as unknown as Document;
      }
      stack.pop();
      nsStack.pop();
      pos = gt + 1;
      continue;
    }

    // Opening or self-closing tag
    let gt = -1;
    let quote: string | null = null;
    for (let i = lt + 1; i < len; i += 1) {
      const ch = text[i];
      if (quote) {
        if (ch === quote) quote = null;
      } else if (ch === '"' || ch === "'") {
        quote = ch;
      } else if (ch === '>') {
        gt = i;
        break;
      }
    }
    if (gt < 0) return makeParserErrorDoc('Unterminated opening tag') as unknown as Document;

    let inner = text.slice(lt + 1, gt);
    const selfClosing = inner.endsWith('/');
    if (selfClosing) inner = inner.slice(0, -1);

    const nameMatch = inner.match(/^([A-Za-z_][\w:.-]*)([\s\S]*)$/);
    if (!nameMatch) return makeParserErrorDoc('Invalid tag name') as unknown as Document;

    const qName = nameMatch[1];
    const attrs = parseAttributes(nameMatch[2]);
    if (!attrs) return makeParserErrorDoc(`Malformed attributes on <${qName}>`) as unknown as Document;

    const nextNs: Record<string, string> = { ...nsStack[nsStack.length - 1] };
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'xmlns') {
        nextNs[''] = v;
      } else if (k.startsWith('xmlns:')) {
        nextNs[k.slice(6)] = v;
      }
    }
    nsStack.push(nextNs);

    const { localName, ns } = resolveName(qName, nsStack);
    const el = makeElement(qName, localName, ns, attrs);
    if (stack.length === 1) {
      rootElementCount += 1;
    }
    stack[stack.length - 1].children.push(el);

    if (selfClosing) {
      nsStack.pop();
    } else {
      stack.push(el);
    }
    pos = gt + 1;
  }

  if (stack.length !== 1 || rootElementCount !== 1) {
    return makeParserErrorDoc('Unclosed or missing root element') as unknown as Document;
  }

  return root as unknown as Document;
}

export function installXmlDomParser(): void {
  if (typeof globalThis.DOMParser === 'undefined') {
    (globalThis as unknown as { DOMParser: unknown }).DOMParser = class MiniDOMParser {
      parseFromString(text: string): Document {
        return parseXmlToMiniDom(text);
      }
    };
  }
}

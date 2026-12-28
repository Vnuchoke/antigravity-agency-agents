import { el, sanitizeHref } from './utils.js';

export type InlineToken =
  | { type: 'text'; text: string }
  | { type: 'code'; text: string }
  | { type: 'bold'; children: InlineToken[] }
  | { type: 'italic'; children: InlineToken[] }
  | { type: 'link'; label: string; href: string };

export type MdBlock =
  | { type: 'heading'; level: 1 | 2 | 3 | 4 | 5 | 6; inlines: InlineToken[] }
  | { type: 'paragraph'; inlines: InlineToken[] }
  | { type: 'code'; lang: string; text: string }
  | { type: 'list'; ordered: boolean; items: InlineToken[][] }
  | { type: 'blockquote'; inlines: InlineToken[] }
  | { type: 'hr' };

export type DiffLineKind = 'meta' | 'hunk' | 'add' | 'del' | 'ctx';

export interface DiffLine {
  kind: DiffLineKind;
  text: string;
}

export function parseInlineMarkdown(input: string): InlineToken[] {
  const tokens: InlineToken[] = [];
  let i = 0;

  const pushText = (s: string): void => {
    if (!s) return;
    const prev = tokens[tokens.length - 1];
    if (prev && prev.type === 'text') prev.text += s;
    else tokens.push({ type: 'text', text: s });
  };

  while (i < input.length) {
    // Inline code
    if (input[i] === '`') {
      const end = input.indexOf('`', i + 1);
      if (end !== -1) {
        tokens.push({ type: 'code', text: input.slice(i + 1, end) });
        i = end + 1;
        continue;
      }
    }

    // Markdown link [label](url) — strictly http/https only
    if (input[i] === '[') {
      const closeBracket = input.indexOf(']', i + 1);
      if (closeBracket !== -1 && input[closeBracket + 1] === '(') {
        const closeParen = input.indexOf(')', closeBracket + 2);
        if (closeParen !== -1) {
          const label = input.slice(i + 1, closeBracket);
          const rawUrl = input.slice(closeBracket + 2, closeParen);
          const safe = sanitizeHref(rawUrl);
          if (safe) {
            tokens.push({ type: 'link', label: label || safe, href: safe });
          } else {
            pushText(label || rawUrl);
          }
          i = closeParen + 1;
          continue;
        }
      }
    }

    // Bold **...**
    if (input.startsWith('**', i)) {
      const end = input.indexOf('**', i + 2);
      if (end !== -1) {
        tokens.push({ type: 'bold', children: parseInlineMarkdown(input.slice(i + 2, end)) });
        i = end + 2;
        continue;
      }
    }

    // Italic *...* (simple non-space opener)
    if (input[i] === '*' && input[i + 1] && input[i + 1] !== ' ' && input[i + 1] !== '*') {
      const end = input.indexOf('*', i + 1);
      if (end !== -1) {
        tokens.push({ type: 'italic', children: parseInlineMarkdown(input.slice(i + 1, end)) });
        i = end + 1;
        continue;
      }
    }

    pushText(input[i]!);
    i += 1;
  }

  return tokens;
}

export function parseMarkdownBlocks(raw: string): MdBlock[] {
  const lines = raw.replace(/\r\n/g, '\n').split('\n');
  const blocks: MdBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i]!;

    // Blank line
    if (!line.trim()) {
      i += 1;
      continue;
    }

    // Fenced code block
    const fence = /^```([^\s`]*)\s*$/.exec(line.trim());
    if (fence) {
      const lang = fence[1] || '';
      const buf: string[] = [];
      i += 1;
      while (i < lines.length && !/^```\s*$/.test(lines[i]!.trim())) {
        buf.push(lines[i]!);
        i += 1;
      }
      if (i < lines.length) i += 1;
      blocks.push({ type: 'code', lang, text: buf.join('\n') });
      continue;
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})\s*$/.test(line.trim())) {
      blocks.push({ type: 'hr' });
      i += 1;
      continue;
    }

    // Heading
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      const level = Math.min(Math.max(heading[1]!.length, 1), 6) as 1 | 2 | 3 | 4 | 5 | 6;
      blocks.push({ type: 'heading', level, inlines: parseInlineMarkdown(heading[2]!.trim()) });
      i += 1;
      continue;
    }

    // Blockquote
    if (/^\s*>\s?/.test(line)) {
      const buf: string[] = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i]!)) {
        buf.push(lines[i]!.replace(/^\s*>\s?/, ''));
        i += 1;
      }
      blocks.push({ type: 'blockquote', inlines: parseInlineMarkdown(buf.join(' ')) });
      continue;
    }

    // Unordered / ordered list
    const ulMatch = /^\s*[-*+]\s+(.*)$/.exec(line);
    const olMatch = /^\s*\d+[.)]\s+(.*)$/.exec(line);
    if (ulMatch || olMatch) {
      const ordered = Boolean(olMatch);
      const itemRe = ordered ? /^\s*\d+[.)]\s+(.*)$/ : /^\s*[-*+]\s+(.*)$/;
      const items: InlineToken[][] = [];
      while (i < lines.length) {
        const m = itemRe.exec(lines[i]!);
        if (!m) break;
        items.push(parseInlineMarkdown(m[1]!.trim()));
        i += 1;
      }
      blocks.push({ type: 'list', ordered, items });
      continue;
    }

    // Paragraph
    const buf: string[] = [line.trim()];
    i += 1;
    while (
      i < lines.length &&
      lines[i]!.trim() &&
      !/^```/.test(lines[i]!.trim()) &&
      !/^#{1,6}\s/.test(lines[i]!) &&
      !/^\s*[-*+]\s/.test(lines[i]!) &&
      !/^\s*\d+[.)]\s/.test(lines[i]!) &&
      !/^\s*>\s?/.test(lines[i]!) &&
      !/^(-{3,}|\*{3,}|_{3,})\s*$/.test(lines[i]!.trim())
    ) {
      buf.push(lines[i]!.trim());
      i += 1;
    }
    blocks.push({ type: 'paragraph', inlines: parseInlineMarkdown(buf.join(' ')) });
  }

  return blocks;
}

function renderInlines(tokens: InlineToken[], onOpenExternal?: (url: string) => void): Node[] {
  return tokens.map((tok) => {
    switch (tok.type) {
      case 'text':
        return document.createTextNode(tok.text);
      case 'code':
        return el('code', { class: 'md-code', text: tok.text });
      case 'bold':
        return el('strong', {}, renderInlines(tok.children, onOpenExternal));
      case 'italic':
        return el('em', {}, renderInlines(tok.children, onOpenExternal));
      case 'link': {
        const a = el('a', {
          class: 'md-link',
          href: tok.href,
          target: '_blank',
          rel: 'noopener noreferrer',
          text: tok.label,
        });
        if (onOpenExternal) {
          a.addEventListener('click', (ev) => {
            ev.preventDefault();
            onOpenExternal(tok.href);
          });
        }
        return a;
      }
    }
  });
}

export function renderMarkdownToDom(
  raw: string,
  onOpenExternal?: (url: string) => void,
): HTMLElement {
  const container = el('div', { class: 'md-body' });
  const blocks = parseMarkdownBlocks(raw);
  for (const block of blocks) {
    switch (block.type) {
      case 'heading': {
        const tag = `h${Math.min(Math.max(block.level, 2), 5)}` as 'h2' | 'h3' | 'h4' | 'h5';
        container.appendChild(el(tag, { class: `md-h md-h${block.level}` }, renderInlines(block.inlines, onOpenExternal)));
        break;
      }
      case 'paragraph':
        container.appendChild(el('p', { class: 'md-p' }, renderInlines(block.inlines, onOpenExternal)));
        break;
      case 'code':
        container.appendChild(
          el('pre', { class: 'md-pre' }, [
            el('code', { 'data-lang': block.lang || undefined, text: block.text }),
          ]),
        );
        break;
      case 'blockquote':
        container.appendChild(el('blockquote', { class: 'md-quote' }, renderInlines(block.inlines, onOpenExternal)));
        break;
      case 'list': {
        const listEl = el(block.ordered ? 'ol' : 'ul', { class: 'md-list' });
        for (const item of block.items) {
          listEl.appendChild(el('li', {}, renderInlines(item, onOpenExternal)));
        }
        container.appendChild(listEl);
        break;
      }
      case 'hr':
        container.appendChild(el('hr', { class: 'md-hr' }));
        break;
    }
  }
  return container;
}

export function parseUnifiedDiff(diffText: string): DiffLine[] {
  if (!diffText.trim()) return [];
  const lines = diffText.replace(/\r\n/g, '\n').split('\n');
  return lines.map((line) => {
    if (line.startsWith('@@')) return { kind: 'hunk', text: line };
    if (line.startsWith('diff --git') || line.startsWith('index ') || line.startsWith('--- ') || line.startsWith('+++ ')) {
      return { kind: 'meta', text: line };
    }
    if (line.startsWith('+')) return { kind: 'add', text: line };
    if (line.startsWith('-')) return { kind: 'del', text: line };
    return { kind: 'ctx', text: line };
  });
}

export function renderDiffToDom(diffText: string): HTMLElement {
  const pre = el('div', { class: 'diff-view' });
  const lines = parseUnifiedDiff(diffText);
  for (const line of lines) {
    pre.appendChild(
      el('div', {
        class: `diff-line diff-${line.kind}`,
        text: line.text || ' ',
      }),
    );
  }
  return pre;
}

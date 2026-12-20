import { EditorSelection, EditorState, StateEffect, StateField } from "@codemirror/state";
import { Decoration, EditorView, keymap, lineNumbers, highlightActiveLine, type DecorationSet } from "@codemirror/view";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { markdown } from "@codemirror/lang-markdown";
import { yaml } from "@codemirror/lang-yaml";
import { DEFAULT_FIND_OPTIONS, compileFind, findInText, type FindOptions } from "@mdword/shared";
import { highlightSelectionMatches } from "@codemirror/search";
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { tags } from "@lezer/highlight";
import { dataUrlFold, setImagePayloads, setSourceAnnotation, stubEmbeddedImagesForDisplay } from "./dataUrlFold";

const restoreByView = new WeakMap<EditorView, (display: string) => string>();

const sourceHighlight = HighlightStyle.define([
  { tag: tags.heading, color: "var(--md-ink)", fontWeight: "650" },
  { tag: tags.keyword, color: "var(--md-accent)" },
  { tag: [tags.comment, tags.meta], color: "var(--md-muted)" },
  { tag: [tags.string, tags.special(tags.string)], color: "var(--md-success)" },
  { tag: [tags.link, tags.url], color: "var(--md-accent)" },
  { tag: tags.monospace, color: "var(--md-ink)" }
]);

const setFindMarks = StateEffect.define<{ matches: { from: number; to: number }[]; current: number }>();

const findMarks = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(decos, tr) {
    for (const effect of tr.effects) {
      if (!effect.is(setFindMarks)) continue;
      return Decoration.set(
        effect.value.matches.map((match, i) =>
          Decoration.mark({
            class: i === effect.value.current ? "cm-find-match cm-find-match-current" : "cm-find-match"
          }).range(match.from, match.to)
        ),
        true
      );
    }
    return decos.map(tr.changes);
  },
  provide: (field) => EditorView.decorations.from(field)
});

function bindStub(view: EditorView, source: string): { display: string; urls: string[] } {
  const stub = stubEmbeddedImagesForDisplay(source);
  restoreByView.set(view, stub.restore);
  return { display: stub.display, urls: stub.urls };
}

function restoreSource(view: EditorView, display: string): string {
  return (restoreByView.get(view) ?? ((value) => value))(display);
}

export function createSourceEditor(options: {
  parent: HTMLElement;
  doc: string;
  onChange: (value: string) => void;
  readOnly?: boolean;
}): EditorView {
  const stub = stubEmbeddedImagesForDisplay(options.doc);
  const view = new EditorView({
    parent: options.parent,
    state: EditorState.create({
      doc: stub.display,
      extensions: [
        lineNumbers(),
        highlightActiveLine(),
        history(),
        markdown(),
        yaml(),
        syntaxHighlighting(sourceHighlight, { fallback: true }),
        highlightSelectionMatches(),
        findMarks,
        keymap.of([...defaultKeymap, ...historyKeymap, indentWithTab]),
        EditorView.updateListener.of((update) => {
          if (!update.docChanged) return;
          if (update.transactions.some((tr) => tr.annotation(setSourceAnnotation))) return;
          options.onChange(restoreSource(update.view, update.state.doc.toString()));
        }),
        EditorView.lineWrapping,
        EditorView.editable.of(!options.readOnly),
        ...dataUrlFold(),
        EditorView.theme({
          "&": {
            height: "100%",
            fontSize: "calc(13.5px * var(--ui-scale, 1))",
            backgroundColor: "var(--md-surface)",
            color: "var(--md-ink)"
          },
          ".cm-scroller": {
            fontFamily: "var(--md-source-font, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace)",
            fontSize: "calc(13.5px * var(--ui-scale, 1))"
          },
          ".cm-content": { caretColor: "var(--md-ink)" },
          ".cm-gutters": {
            backgroundColor: "var(--md-chrome)",
            color: "var(--md-muted)",
            borderRight: "1px solid var(--md-line)"
          },
          ".cm-activeLine, .cm-activeLineGutter": {
            backgroundColor: "color-mix(in srgb, var(--md-accent) 12%, transparent)"
          }
        })
      ]
    })
  });
  restoreByView.set(view, stub.restore);
  if (stub.urls.length) {
    view.dispatch({ effects: setImagePayloads.of(stub.urls), annotations: setSourceAnnotation.of(true) });
  }
  return view;
}

export function setSource(view: EditorView, doc: string, options?: { undoable?: boolean }): void {
  const { display, urls } = bindStub(view, doc);
  if (view.state.doc.toString() === display) return;
  view.dispatch({
    changes: { from: 0, to: view.state.doc.length, insert: display },
    effects: setImagePayloads.of(urls),
    ...(options?.undoable ? {} : { annotations: setSourceAnnotation.of(true) })
  });
}

export function findInSource(
  view: EditorView,
  query: string,
  direction: 1 | -1,
  options: FindOptions = DEFAULT_FIND_OPTIONS
): { count: number; index: number; error?: string } {
  const compiled = compileFind(query, options);
  if (!compiled) return { count: 0, index: -1 };
  if (!compiled.ok) {
    view.dispatch({ effects: setFindMarks.of({ matches: [], current: -1 }) });
    return { count: 0, index: -1, error: compiled.error };
  }
  const ranges = findInText(view.state.doc.toString(), compiled.re, "", options.regex);
  if (!ranges.length) {
    view.dispatch({ effects: setFindMarks.of({ matches: [], current: -1 }) });
    return { count: 0, index: -1 };
  }
  const caret = direction === 1 ? view.state.selection.main.to : view.state.selection.main.from;
  let index = -1;
  if (direction === 1) {
    index = ranges.findIndex((r) => r.from >= caret);
    if (index < 0) index = 0;
  } else {
    for (let i = ranges.length - 1; i >= 0; i--) {
      if ((ranges[i]?.from ?? 0) < caret) {
        index = i;
        break;
      }
    }
    if (index < 0) index = ranges.length - 1;
  }
  const current = ranges[index]!;
  view.dispatch({
    selection: EditorSelection.range(current.from, current.to),
    effects: setFindMarks.of({ matches: ranges, current: index }),
    scrollIntoView: true
  });
  return { count: ranges.length, index };
}

/** Replace the selected match (when it is one), then move to the next. */
export function replaceInSource(view: EditorView, query: string, replace: string, options: FindOptions) {
  const compiled = compileFind(query, options);
  if (compiled && compiled.ok) {
    const sel = view.state.selection.main;
    const hit = findInText(view.state.doc.toString(), compiled.re, replace, options.regex).find(
      (r) => r.from === sel.from && r.to === sel.to
    );
    if (hit) view.dispatch({ changes: { from: hit.from, to: hit.to, insert: hit.replacement } });
  }
  return findInSource(view, query, 1, options);
}

/** Replace every match in one change set (one undo step). */
export function replaceAllInSource(view: EditorView, query: string, replace: string, options: FindOptions): number {
  const compiled = compileFind(query, options);
  if (!compiled || !compiled.ok) return 0;
  const ranges = findInText(view.state.doc.toString(), compiled.re, replace, options.regex);
  if (!ranges.length) return 0;
  view.dispatch({ changes: ranges.map((r) => ({ from: r.from, to: r.to, insert: r.replacement })) });
  view.dispatch({ effects: setFindMarks.of({ matches: [], current: -1 }) });
  return ranges.length;
}

export function clearFindInSource(view: EditorView): void {
  view.dispatch({ effects: setFindMarks.of({ matches: [], current: -1 }) });
}

export {
  findDataUrlRanges,
  foldEmbeddedDataUrls,
  stubEmbeddedImages,
  stubEmbeddedImagesForDisplay
} from "./dataUrlFold";

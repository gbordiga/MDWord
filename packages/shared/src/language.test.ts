import { describe, expect, it } from "vitest";
import { detectLanguage, documentPlainText, resolveDocumentLanguage } from "./language";

const ITALIAN =
  "La procedura descrive come il responsabile della qualità verifica i documenti e registra le non conformità. Questo controllo si applica a tutti i processi del sistema.";
const ITALIAN_ORDINARY =
  "Il responsabile verifica i documenti e registra le non conformità. La procedura si applica a tutti i processi del sistema di qualità.";
const ENGLISH =
  "The procedure describes how the quality manager reviews the documents and records nonconformities. This check applies to every process in the system.";
const FRENCH =
  "La procédure décrit comment le responsable qualité vérifie les documents et enregistre les non-conformités. Ce contrôle s'applique à tous les processus du système.";
const GERMAN =
  "Das Verfahren beschreibt, wie der Qualitätsmanager die Dokumente prüft und Abweichungen erfasst. Diese Prüfung gilt für alle Prozesse des Systems.";
const SPANISH =
  "El procedimiento describe cómo el responsable de calidad verifica los documentos y registra las no conformidades. Este control se aplica a todos los procesos del sistema.";
const PORTUGUESE =
  "O gestor deve verificar os documentos quando o processo muda. Este controle se aplica como regra para todas as unidades.";

describe("detectLanguage", () => {
  it("recognizes common document languages", async () => {
    expect(await detectLanguage(ITALIAN)).toBe("it");
    expect(await detectLanguage(ITALIAN_ORDINARY)).toBe("it");
    expect(await detectLanguage(ENGLISH)).toBe("en");
    expect(await detectLanguage(FRENCH)).toBe("fr");
    expect(await detectLanguage(GERMAN)).toBe("de");
    expect(await detectLanguage(SPANISH)).toBe("es");
    expect(await detectLanguage(PORTUGUESE)).toBe("pt");
  });

  it("stays empty for short or code-like samples", async () => {
    expect(await detectLanguage("")).toBe("");
    expect(await detectLanguage("# ")).toBe("");
    expect(await detectLanguage("Hello MDWord")).toBe("");
    expect(await detectLanguage("const value = items.map((item) => item.id);")).toBe("");
  });
});

describe("documentPlainText", () => {
  it("keeps prose and drops code", () => {
    const text = documentPlainText({
      type: "root",
      children: [
        { type: "paragraph", children: [{ type: "text", value: "Visible sentence." }] },
        { type: "code", value: "secret_token = 1" },
        { type: "paragraph", children: [{ type: "inlineCode", value: "alsoHidden" }] }
      ]
    });
    expect(text).toContain("Visible sentence.");
    expect(text).not.toContain("secret_token");
    expect(text).not.toContain("alsoHidden");
  });

  it("drops MyST code, math, and mermaid directive source", () => {
    const english =
      "The procedure describes how the quality manager reviews the documents and records nonconformities.";
    const text = documentPlainText({
      type: "root",
      children: [
        { type: "paragraph", children: [{ type: "text", value: "Visible sentence." }] },
        {
          type: "mystDirective",
          name: "code",
          value: english,
          children: [{ type: "code", lang: "python", value: english }]
        },
        {
          type: "mystDirective",
          name: "math",
          value: "E = mc^2",
          children: [{ type: "math", value: "E = mc^2" }]
        },
        {
          type: "mystDirective",
          name: "mermaid",
          value: english,
          children: [{ type: "mermaid", value: english }]
        }
      ]
    });
    expect(text).toContain("Visible sentence.");
    expect(text).not.toContain("quality manager");
    expect(text).not.toContain("mc^2");
  });

  it("keeps callout prose", () => {
    const text = documentPlainText({
      type: "root",
      children: [
        {
          type: "mystDirective",
          name: "note",
          value: "Keep this warning.",
          children: [
            {
              type: "admonition",
              children: [{ type: "paragraph", children: [{ type: "text", value: "Keep this warning." }] }]
            }
          ]
        }
      ]
    });
    expect(text).toContain("Keep this warning.");
  });

  it("keeps figure captions from directive value", () => {
    const text = documentPlainText({
      type: "root",
      children: [
        {
          type: "mystDirective",
          name: "figure",
          args: "./images/pump.png",
          value: "Schema della pompa di processo.",
          children: [{ type: "image", url: "./images/pump.png" }]
        }
      ]
    });
    expect(text).toContain("Schema della pompa di processo.");
    expect(text).not.toContain("pump.png");
  });

  it("keeps a figure or image caption that lives only on options.alt", () => {
    const text = documentPlainText({
      type: "root",
      children: [
        {
          type: "mystDirective",
          name: "image",
          args: "./images/pump.png",
          options: { alt: "Schema della pompa di processo." },
          children: [{ type: "image", url: "./images/pump.png" }]
        },
        {
          type: "mystDirective",
          name: "figure",
          options: { alt: "Dettaglio della valvola di scarico." },
          children: [{ type: "container", kind: "figure", children: [] }]
        },
        {
          type: "mystDirective",
          name: "figure",
          args: "./images/pump.png",
          options: { alt: "pump.png" },
          children: [{ type: "image", url: "./images/pump.png" }]
        },
        {
          type: "mystDirective",
          name: "image",
          args: "./images/empty.png",
          options: { alt: "" }
        },
        {
          type: "mystDirective",
          name: "image",
          args: "./images/path.png",
          options: { alt: "./images/path.png" }
        },
        {
          type: "mystDirective",
          name: "figure",
          args: "https://cdn.example.com/a.png",
          options: { alt: "https://cdn.example.com/a.png" }
        },
        {
          type: "mystDirective",
          name: "figure",
          options: {
            alt: "```mermaid\ngraph TD\n  A-->B\n```\nThe procedure describes how the quality manager reviews the documents."
          },
          children: [{ type: "container", kind: "figure", children: [] }]
        }
      ]
    });
    expect(text).toContain("Schema della pompa di processo.");
    expect(text).toContain("Dettaglio della valvola di scarico.");
    expect(text).not.toContain("pump.png");
    expect(text).not.toContain("./images/path.png");
    expect(text).not.toContain("https://cdn.example.com/a.png");
    expect(text).not.toContain("quality manager");
    expect(text).not.toContain("A-->B");
  });

  it("keeps image and imageReference alt captions and drops filenames and URLs", () => {
    const text = documentPlainText({
      type: "root",
      children: [
        { type: "image", url: "./images/pump.png", alt: "Schema della pompa di processo." },
        {
          type: "imageReference",
          identifier: "img-x",
          label: "img-x",
          alt: "Dettaglio della valvola di scarico."
        },
        { type: "image", url: "./images/pump.png", alt: "pump.png" },
        { type: "image", url: "https://cdn.example.com/a.png", alt: "https://cdn.example.com/a.png" },
        { type: "image", url: "./images/empty.png", alt: "" },
        { type: "image", url: "./images/path.png", alt: "./images/path.png" },
        {
          type: "mystDirective",
          name: "figure",
          value: "![Schema della pompa][img-x]",
          children: [
            {
              type: "container",
              kind: "figure",
              children: [
                {
                  type: "image",
                  url: "data:image/png;base64,AAAA",
                  alt: "Schema della pompa dopo il collaudo."
                }
              ]
            }
          ]
        }
      ]
    });
    expect(text).toContain("Schema della pompa di processo.");
    expect(text).toContain("Dettaglio della valvola di scarico.");
    expect(text).toContain("Schema della pompa dopo il collaudo.");
    expect(text).not.toContain("pump.png");
    expect(text).not.toContain("https://cdn.example.com/a.png");
    expect(text).not.toContain("./images/path.png");
    expect(text).not.toContain("![Schema della pompa]");
  });

  it("skips fenced source left in an image alt", () => {
    const english =
      "The procedure describes how the quality manager reviews the documents and records nonconformities.";
    const text = documentPlainText({
      type: "root",
      children: [
        { type: "paragraph", children: [{ type: "text", value: "Visible sentence." }] },
        { type: "image", url: "./images/diagram.png", alt: `\`\`\`mermaid\ngraph TD\n  A-->B\n\`\`\`\n${english}` },
        { type: "imageReference", identifier: "img-x", alt: `~~~\n${english}\n~~~` }
      ]
    });
    expect(text).toContain("Visible sentence.");
    expect(text).not.toContain("quality manager");
    expect(text).not.toContain("A-->B");
  });

  it("keeps table captions from directive args", () => {
    const text = documentPlainText({
      type: "root",
      children: [
        {
          type: "mystDirective",
          name: "table",
          args: "Riepilogo dei registri di qualità.",
          value: "| Voce | Valore |\n| --- | --- |\n| A | 1 |",
          children: [
            {
              type: "table",
              children: [
                {
                  type: "tableRow",
                  children: [{ type: "tableCell", children: [{ type: "text", value: "A" }] }]
                }
              ]
            }
          ]
        }
      ]
    });
    expect(text).toContain("Riepilogo dei registri di qualità.");
    expect(text).not.toContain("| --- |");
  });

  it("keeps callout titles from directive args", () => {
    const text = documentPlainText({
      type: "root",
      children: [
        {
          type: "mystDirective",
          name: "warning",
          args: "Chiudere la valvola di scarico.",
          children: [
            { type: "paragraph", children: [{ type: "text", value: "Il turno è finito." }] }
          ]
        }
      ]
    });
    expect(text).toContain("Chiudere la valvola di scarico.");
    expect(text).toContain("Il turno è finito.");
  });

  it("keeps a mermaid figure caption without the diagram source", () => {
    const english =
      "The procedure describes how the quality manager reviews the documents and records nonconformities.";
    const text = documentPlainText({
      type: "root",
      children: [
        {
          type: "mystDirective",
          name: "figure",
          value: `\`\`\`mermaid\ngraph TD\n  A-->B\n\`\`\`\n\n${english}`,
          children: [
            {
              type: "container",
              kind: "figure",
              children: [
                { type: "code", lang: "mermaid", value: `graph TD\n  A-->B\n${english}` },
                {
                  type: "paragraph",
                  children: [{ type: "text", value: "Schema della pompa di processo." }]
                }
              ]
            }
          ]
        }
      ]
    });
    expect(text).toContain("Schema della pompa di processo.");
    expect(text).not.toContain("quality manager");
    expect(text).not.toContain("A-->B");
  });

  it("skips a tilde-fenced diagram or code block left in a figure value", () => {
    const english =
      "The procedure describes how the quality manager reviews the documents and records nonconformities.";
    const diagram = documentPlainText({
      type: "root",
      children: [
        {
          type: "mystDirective",
          name: "figure",
          value: `  ~~~mermaid\ngraph TD\n  A-->B\n~~~\n\n${english}`,
          children: [
            {
              type: "paragraph",
              children: [{ type: "text", value: "Schema della pompa di processo." }]
            }
          ]
        }
      ]
    });
    expect(diagram).toContain("Schema della pompa di processo.");
    expect(diagram).not.toContain("quality manager");
    expect(diagram).not.toContain("A-->B");

    const code = documentPlainText({
      type: "root",
      children: [
        {
          type: "mystDirective",
          name: "figure",
          value: `~~~python\n${english}\nprint("ok")\n~~~`,
          children: [
            {
              type: "paragraph",
              children: [{ type: "text", value: "Schema della pompa di processo." }]
            }
          ]
        }
      ]
    });
    expect(code).toContain("Schema della pompa di processo.");
    expect(code).not.toContain("quality manager");
    expect(code).not.toContain("print");
  });

  it("keeps a figure caption with a long newline run, quickly", () => {
    const started = Date.now();
    // Interior newlines survive trim. Repeated newlines are the shape CodeQL flagged.
    const caption = `Schema della pompa di processo.${"\n".repeat(100_000)}Fine.`;
    const text = documentPlainText({
      type: "root",
      children: [
        {
          type: "mystDirective",
          name: "figure",
          value: caption,
          children: [{ type: "image", url: "./images/pump.png" }]
        }
      ]
    });
    expect(text).toContain("Schema della pompa di processo.");
    expect(text).toContain("Fine.");
    expect(Date.now() - started).toBeLessThan(500);
  });

  it("still skips fenced figure source after a long newline run", () => {
    const started = Date.now();
    const english =
      "The procedure describes how the quality manager reviews the documents and records nonconformities.";
    const text = documentPlainText({
      type: "root",
      children: [
        {
          type: "mystDirective",
          name: "figure",
          value: `${"\n".repeat(1_000)}\`\`\`mermaid\ngraph TD\n  A-->B\n\`\`\`${"\n".repeat(100_000)}\n${english}`,
          children: [
            {
              type: "paragraph",
              children: [{ type: "text", value: "Schema della pompa di processo." }]
            }
          ]
        }
      ]
    });
    expect(text).toContain("Schema della pompa di processo.");
    expect(text).not.toContain("quality manager");
    expect(text).not.toContain("A-->B");
    expect(Date.now() - started).toBeLessThan(500);
  });
});

describe("resolveDocumentLanguage", () => {
  it("prefers an explicit frontmatter tag", async () => {
    expect(await resolveDocumentLanguage({ language: "it-IT" }, ENGLISH)).toBe("it-IT");
    expect(await resolveDocumentLanguage({ lingua: "de" }, ENGLISH)).toBe("de");
  });

  it("falls back to the body when the file has no language", async () => {
    expect(await resolveDocumentLanguage({}, ITALIAN)).toBe("it");
    expect(await resolveDocumentLanguage({ title: "Untitled" }, "Hello")).toBe("");
  });

  it("uses Italian image alt captions when they are the only substantial prose", async () => {
    expect(
      await resolveDocumentLanguage(
        {},
        {
          type: "root",
          children: [
            { type: "image", url: "./images/pump.png", alt: ITALIAN },
            {
              type: "imageReference",
              identifier: "img-valve",
              label: "img-valve",
              alt: ITALIAN_ORDINARY
            },
            {
              type: "mystDirective",
              name: "figure",
              value: "![pompa][img-pump]",
              children: [
                {
                  type: "container",
                  kind: "figure",
                  children: [{ type: "image", url: "data:image/png;base64,AAAA", alt: ITALIAN }]
                }
              ]
            },
            { type: "image", url: "./images/photo.png", alt: "photo.png" },
            { type: "image", url: "https://cdn.example.com/en.png", alt: "https://cdn.example.com/en.png" }
          ]
        }
      )
    ).toBe("it");
  });

  it("uses Italian figure :alt: text when that is the only substantial prose", async () => {
    expect(
      await resolveDocumentLanguage(
        {},
        {
          type: "root",
          children: [
            {
              type: "mystDirective",
              name: "image",
              args: "./images/pump.png",
              options: { alt: ITALIAN },
              children: [{ type: "image", url: "./images/pump.png" }]
            },
            {
              type: "mystDirective",
              name: "figure",
              options: { alt: ITALIAN_ORDINARY },
              children: [{ type: "container", kind: "figure", children: [] }]
            },
            {
              type: "mystDirective",
              name: "figure",
              args: "./images/photo.png",
              options: { alt: "photo.png" }
            }
          ]
        }
      )
    ).toBe("it");
  });

  it("uses Italian captions and titles when they are the visible prose", async () => {
    expect(
      await resolveDocumentLanguage(
        {},
        {
          type: "root",
          children: [
            {
              type: "mystDirective",
              name: "figure",
              args: "./images/pump.png",
              value: ITALIAN,
              children: [{ type: "image", url: "./images/pump.png" }]
            },
            {
              type: "mystDirective",
              name: "table",
              args: ITALIAN_ORDINARY,
              children: [
                {
                  type: "table",
                  children: [
                    {
                      type: "tableRow",
                      children: [{ type: "tableCell", children: [{ type: "text", value: "A" }] }]
                    }
                  ]
                }
              ]
            },
            {
              type: "mystDirective",
              name: "note",
              args: "Attenzione al controllo qualità.",
              children: [{ type: "paragraph", children: [{ type: "text", value: "Vedi allegato." }] }]
            }
          ]
        }
      )
    ).toBe("it");
  });

  it("ignores English diagram source when the prose is Italian", async () => {
    const english =
      "The procedure describes how the quality manager reviews the documents and records nonconformities. This check applies to every process in the system.";
    expect(
      await resolveDocumentLanguage(
        {},
        {
          type: "root",
          children: [
            { type: "paragraph", children: [{ type: "text", value: ITALIAN_ORDINARY }] },
            {
              type: "mystDirective",
              name: "mermaid",
              value: `${english} ${english}`,
              children: [{ type: "mermaid", value: `${english} ${english}` }]
            }
          ]
        }
      )
    ).toBe("it");
  });
});

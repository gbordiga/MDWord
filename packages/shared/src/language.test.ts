import { describe, expect, it } from "vitest";
import { detectLanguage, documentPlainText, resolveDocumentLanguage } from "./language";

const ITALIAN =
  "La procedura descrive come il responsabile della qualità verifica i documenti e registra le non conformità. Questo controllo si applica a tutti i processi del sistema.";
const ENGLISH =
  "The procedure describes how the quality manager reviews the documents and records nonconformities. This check applies to every process in the system.";
const FRENCH =
  "La procédure décrit comment le responsable qualité vérifie les documents et enregistre les non-conformités. Ce contrôle s'applique à tous les processus du système.";
const GERMAN =
  "Das Verfahren beschreibt, wie der Qualitätsmanager die Dokumente prüft und Abweichungen erfasst. Diese Prüfung gilt für alle Prozesse des Systems.";
const SPANISH =
  "El procedimiento describe cómo el responsable de calidad verifica los documentos y registra las no conformidades. Este control se aplica a todos los procesos del sistema.";

describe("detectLanguage", () => {
  it("recognizes common document languages", () => {
    expect(detectLanguage(ITALIAN)).toBe("it");
    expect(detectLanguage(ENGLISH)).toBe("en");
    expect(detectLanguage(FRENCH)).toBe("fr");
    expect(detectLanguage(GERMAN)).toBe("de");
    expect(detectLanguage(SPANISH)).toBe("es");
  });

  it("stays empty for short or code-like samples", () => {
    expect(detectLanguage("")).toBe("");
    expect(detectLanguage("# ")).toBe("");
    expect(detectLanguage("Hello MDWord")).toBe("");
    expect(detectLanguage("const value = items.map((item) => item.id);")).toBe("");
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
});

describe("resolveDocumentLanguage", () => {
  it("prefers an explicit frontmatter tag", () => {
    expect(resolveDocumentLanguage({ language: "it-IT" }, ENGLISH)).toBe("it-IT");
    expect(resolveDocumentLanguage({ lingua: "de" }, ENGLISH)).toBe("de");
  });

  it("falls back to the body when the file has no language", () => {
    expect(resolveDocumentLanguage({}, ITALIAN)).toBe("it");
    expect(resolveDocumentLanguage({ title: "Untitled" }, "Hello")).toBe("");
  });
});

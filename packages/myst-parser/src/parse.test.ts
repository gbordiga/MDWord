import { describe, expect, it } from "vitest";
import { parseMarkdown } from "./parse";

describe("page-break directive", () => {
  it("parses :::{page-break} without a myst unknown-directive error", () => {
    const result = parseMarkdown(`# Page break

First page content.

:::{page-break}
:::

Second page content.
`);
    const blob = JSON.stringify(result.ast);
    expect(blob).toContain("page-break");
    expect(result.diagnostics.filter((d) => d.code === "myst")).toEqual([]);
    expect(result.diagnostics.some((d) => /unknown directive/i.test(d.message))).toBe(false);
  });

  it("accepts standard MyST table :widths: without a myst unexpected-option warning", () => {
    const result = parseMarkdown(`:::{table} Caption
:widths: 20 80
:align: center

| A | B |
| --- | --- |
| 1 | 2 |
:::
`);
    expect(result.diagnostics.some((d) => /unexpected option "widths"/i.test(d.message))).toBe(false);
    expect(result.diagnostics.filter((d) => d.code === "myst")).toEqual([]);
    const dir = result.ast.children?.find((node) => node.type === "mystDirective" && node.name === "table");
    expect(dir?.options).toMatchObject({ widths: "20 80", align: "center" });
  });

  it("parses a large embedded image without hanging and keeps the payload", () => {
    const payload = "A".repeat(200_000);
    const src = `data:image/png;base64,${payload}`;
    const started = Date.now();
    const result = parseMarkdown(`![pic](${src})\n`);
    expect(Date.now() - started).toBeLessThan(250);
    const blob = JSON.stringify(result.ast);
    expect(blob).toContain(src);
    expect(blob).not.toContain("MDWORDIMG");
  });

  it("resolves a CommonMark reference image whose definition is a data URL", () => {
    const src = `data:image/jpeg;base64,/9j/${"B".repeat(200)}`;
    const result = parseMarkdown(`# Foto

![pic][img-pump]

| a | ![cell][img-pump] |
| --- | --- |

[img-pump]: ${src}
`);
    const blob = JSON.stringify(result.ast);
    expect(blob).toContain(src);
    expect(blob.match(/"type":"image"/g)?.length).toBeGreaterThanOrEqual(2);
    expect(blob).not.toContain("img-pump");
  });

  it("normalizes loose task lists to checked listItems like tight task lists", () => {
    const result = parseMarkdown(`*   [ ] Aggiornare eventuali rinvii interni al precedente **§6.5** nel testo di \`ID010.md\`.

*   [x] **Verificare** l'allineamento.

*   [ ] Effettuare un ultimo passaggio.
`);
    const list = result.ast.children?.[0];
    expect(list?.type).toBe("list");
    const items = list?.children ?? [];
    expect(items).toHaveLength(3);
    expect(items.map((item) => item.checked)).toEqual([false, true, false]);
    expect(JSON.stringify(items)).not.toContain("task-list-item-checkbox");
    expect(items[0]?.children?.[0]?.children?.[0]).toMatchObject({
      type: "text",
      value: "Aggiornare eventuali rinvii interni al precedente "
    });
    expect(items[1]?.children?.[0]?.children?.[0]?.type).toBe("strong");
  });
});

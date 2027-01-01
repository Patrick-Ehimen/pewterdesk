import { describe, expect, it } from "vitest";
import {
  numbering,
  parseBlocks,
  parseInline,
  plainInline,
  serializeBlocks,
  setColor,
  shortcutAt,
  toggleMark,
} from "./noteBlocks";

const ID = "8e5c1f0a-3b4d-4c6e-9f10-2a3b4c5d6e7f";
const roundTrip = (text: string) => serializeBlocks(parseBlocks(text));

describe("note blocks", () => {
  it("reads every kind of block, and writes it back as it was", () => {
    const text = [
      "Crypto Traders",
      "# One",
      "## Two",
      "### Three",
      "- bullet",
      "  - nested",
      "1. first",
      "2. second",
      "- [ ] open",
      "- [x] done",
      "> a quote",
      "> [!warning] Mind the funding",
      "> second line",
      "```ts",
      "const x = 1;",
      "",
      "```",
      "---",
      `![Entry|320](img:${ID})`,
      "",
    ].join("\n");
    const blocks = parseBlocks(text);
    expect(blocks.map((b) => b.kind)).toEqual([
      "p",
      "h1",
      "h2",
      "h3",
      "bullet",
      "bullet",
      "number",
      "number",
      "check",
      "check",
      "quote",
      "callout",
      "code",
      "divider",
      "image",
      "p",
    ]);
    expect(blocks[5]?.indent).toBe(1);
    expect(blocks[9]?.checked).toBe(true);
    expect(blocks[11]).toMatchObject({ callout: "warning", text: "Mind the funding\nsecond line" });
    expect(blocks[12]).toMatchObject({ lang: "ts", text: "const x = 1;\n" });
    expect(blocks[14]).toMatchObject({ text: "Entry", image: { id: ID, width: 320 } });
    expect(serializeBlocks(blocks)).toBe(text);
  });

  it("numbers a list from its first number, through nested items, and again after a break", () => {
    expect(roundTrip("3. a\n7. b\n  - x\n9. c\npara\n5. d")).toBe(
      "3. a\n4. b\n  - x\n5. c\npara\n5. d",
    );
    const blocks = parseBlocks("1. a\n  1. b\n2. c");
    expect([...numbering(blocks).values()]).toEqual([1, 1, 2]);
  });

  it("counts on past a picture, code or a callout under an item", () => {
    const nums = (text: string) => [...numbering(parseBlocks(text)).values()];
    expect(nums(`1. a\n![](img:${ID})\n1. b`)).toEqual([1, 2]);
    expect(nums("1. a\n```\nx\n```\n2. b\n> [!tip] c\n3. d")).toEqual([1, 2, 3]);
    expect(nums("1. a\ntext\n1. b")).toEqual([1, 1]);
  });

  it("keeps the number a list was started at", () => {
    const text = "1. a\nwords\n2. b\n3. c";
    expect(roundTrip(text)).toBe(text);
    expect(shortcutAt("2. ")).toMatchObject({ kind: "number", length: 3, start: 2 });
    // Items left after the first is deleted count from 1 again.
    const [, ...rest] = parseBlocks("1. a\n2. b\n3. c");
    expect(serializeBlocks(rest)).toBe("1. b\n2. c");
  });

  it("reads the old editor's notes: 1) and * marks", () => {
    expect(parseBlocks("1) a\n* b").map((b) => b.kind)).toEqual(["number", "bullet"]);
  });

  it("knows the marks typed at a line's start", () => {
    expect(shortcutAt("- ")).toMatchObject({ kind: "bullet", length: 2 });
    expect(shortcutAt("1. ")).toMatchObject({ kind: "number", length: 3 });
    expect(shortcutAt("[] ")).toMatchObject({ kind: "check", length: 3 });
    expect(shortcutAt("[x] ")).toMatchObject({ kind: "check", checked: true });
    expect(shortcutAt("## ")).toMatchObject({ kind: "h2", length: 3 });
    expect(shortcutAt("```")).toMatchObject({ kind: "code" });
    expect(shortcutAt("---")).toMatchObject({ kind: "divider" });
    expect(shortcutAt("hello")).toBeUndefined();
  });
});

describe("inline marks", () => {
  it("finds bold, italic, code, links and bare addresses, with where each starts", () => {
    const nodes = parseInline("a **b** *c* `d` [e](https://x.io) https://y.io/p. [[Plan]]");
    expect(nodes.map((n) => n.t)).toEqual([
      "text",
      "b",
      "text",
      "i",
      "text",
      "code",
      "text",
      "link",
      "text",
      "url",
      "text",
      "wiki",
    ]);
    expect(nodes[5]).toMatchObject({ s: "d", at: 13 });
    expect(nodes[9]).toMatchObject({ s: "https://y.io/p" });
    expect(nodes[11]).toMatchObject({ s: "Plan" });
  });

  it("leaves lone marks as text", () => {
    expect(parseInline("2 * 3 * 4").map((n) => n.t)).toEqual(["text"]);
    expect(parseInline("snake_case_name").map((n) => n.t)).toEqual(["text"]);
  });

  it("gives the words without their marks", () => {
    expect(plainInline("**BTC** to [100k](https://x.io) ~~soon~~")).toBe("BTC to 100k soon");
  });

  it("wraps a selection in a mark, and takes it off again", () => {
    const on = toggleMark("buy the dip", 4, 7, "**");
    expect(on).toEqual({ text: "buy **the** dip", from: 6, to: 9 });
    expect(toggleMark(on.text, on.from, on.to, "**")).toEqual({
      text: "buy the dip",
      from: 4,
      to: 7,
    });
  });
});

describe("colours", () => {
  it("reads coloured and highlighted words, nested and with marks inside", () => {
    const [node] = parseInline("[**risk** off]{.bg-yellow}");
    expect(node).toMatchObject({ t: "color", color: "yellow", bg: true });
    const nested = parseInline("[[cut]{.blue}]{.bg-pink}");
    expect(nested[0]).toMatchObject({
      t: "color",
      bg: true,
      kids: [{ t: "color", color: "blue" }],
    });
    expect(plainInline("a [b]{.teal} c")).toBe("a b c");
    // Not a colour this app has: left as typed.
    expect(parseInline("[x]{.red}").map((n) => n.t)).toEqual(["text"]);
    // A link is still a link.
    expect(parseInline("[x](https://a.io)")[0]?.t).toBe("link");
  });

  it("colours a selection, changes it, and takes it off", () => {
    const on = setColor("buy the dip", 4, 7, false, "blue");
    expect(on).toEqual({ text: "buy [the]{.blue} dip", from: 5, to: 8 });
    const changed = setColor(on.text, on.from, on.to, false, "pink");
    expect(changed.text).toBe("buy [the]{.pink} dip");
    // A highlight on the same words nests rather than replacing the colour.
    expect(setColor(changed.text, 5, 8, true, "yellow").text).toBe(
      "buy [[the]{.bg-yellow}]{.pink} dip",
    );
    expect(setColor(changed.text, changed.from, changed.to, false, undefined)).toEqual({
      text: "buy the dip",
      from: 4,
      to: 7,
    });
    // The whole span chosen, as the block menu does.
    expect(setColor("[all]{.teal}", 0, 12, false, "gray").text).toBe("[all]{.gray}");
    expect(setColor("[all]{.teal}", 0, 12, false, undefined).text).toBe("all");
  });
});

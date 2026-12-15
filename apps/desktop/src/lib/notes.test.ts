import { describe, expect, it } from "vitest";
import {
  imagesIn,
  imageType,
  isEmptyNote,
  MAX_NOTE_IMAGES,
  mergeNotes,
  type Note,
  type NoteImage,
  notePreview,
  noteTitle,
  restoreNote,
  searchNotes,
} from "./notes";

const ID = "8e5c1f0a-3b4d-4c6e-9f10-2a3b4c5d6e7f";
const ID2 = "1e5c1f0a-3b4d-4c6e-9f10-2a3b4c5d6e7f";
const note = (id: string, text: string, updatedAt: number): Note => ({
  id,
  text,
  images: [],
  createdAt: 0,
  updatedAt,
});

describe("notes", () => {
  it("titles a note by its first line with words, marks left off", () => {
    expect(noteTitle("\n\n## Meme Notes\n1. one")).toBe("Meme Notes");
    expect(noteTitle("1. Let's try trading")).toBe("Let's try trading");
    expect(noteTitle("- [ ] check funding")).toBe("check funding");
    expect(noteTitle("   ")).toBe("");
    expect(noteTitle(`![](img:${ID})\n---\n**Plan** for [BTC](https://x.com)`)).toBe(
      "Plan for BTC",
    );
    expect(noteTitle("> [!tip] Wait for the close")).toBe("Wait for the close");
  });

  it("previews the words after the title", () => {
    expect(notePreview("Title\n- one\n- **two**")).toBe("one · two");
  });

  it("restores only what is a note", () => {
    expect(restoreNote(ID, { text: "hi", updatedAt: 5 })).toEqual({
      id: ID,
      text: "hi",
      images: [],
      createdAt: 5,
      updatedAt: 5,
    });
    expect(restoreNote("not-a-uuid", { text: "hi" })).toBeUndefined();
    expect(restoreNote(ID, { text: 3 })).toBeUndefined();
  });

  it("searches every word", () => {
    const notes = [note(ID, "Trading between 8am-12pm", 1), note(ID2, "community", 2)];
    expect(searchNotes(notes, "trading 8am").map((n) => n.id)).toEqual([ID]);
    expect(searchNotes(notes, "")).toHaveLength(2);
  });

  it("merges by the later change, and keeps deletions deleted", () => {
    const local = [note(ID, "newer here", 10)];
    const cloud = [note(ID, "older there", 5), note(ID2, "only there", 7)];
    const { notes, toPush } = mergeNotes(local, cloud, new Set());
    expect(notes.map((n) => n.text)).toEqual(["newer here", "only there"]);
    expect(toPush.map((n) => n.id)).toEqual([ID]);
    expect(mergeNotes([], cloud, new Set([ID2])).notes.map((n) => n.id)).toEqual([ID]);
    // The cloud's later copy wins, and nothing goes up.
    expect(mergeNotes([note(ID, "old", 1)], cloud, new Set()).toPush).toEqual([]);
  });
});

describe("pictures in notes", () => {
  const PATH = `${ID}/${"a".repeat(32)}.png`;

  it("keeps only pictures that are well formed, once each, and a path only if it's one the cloud gave", () => {
    const n = restoreNote(ID, {
      text: "Goals",
      images: [
        { id: ID2, type: "png", path: PATH },
        { id: ID2, type: "png" },
        { id: ID, type: "jpeg", path: "../../etc/passwd" },
        { id: "nope", type: "png" },
        { id: ID, type: "gif" },
        "junk",
      ],
    });
    expect(n?.images).toEqual([
      { id: ID2, type: "png", path: PATH },
      { id: ID, type: "jpeg" },
    ]);
  });

  it("caps a note's pictures", () => {
    const many = Array.from({ length: 30 }, (_, i) => ({
      id: `${String(i).padStart(8, "0")}-3b4d-4c6e-9f10-2a3b4c5d6e7f`,
      type: "png",
    }));
    expect(restoreNote(ID, { text: "", images: many })?.images).toHaveLength(MAX_NOTE_IMAGES);
  });

  it("knows a PNG or JPEG by its bytes, and nothing else", () => {
    const pad = new Array(20).fill(0);
    expect(
      imageType(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...pad])),
    ).toBe("png");
    expect(imageType(new Uint8Array([0xff, 0xd8, 0xff, ...pad]))).toBe("jpeg");
    expect(imageType(new Uint8Array([0x47, 0x49, 0x46, 0x38, ...pad]))).toBeUndefined();
    expect(imageType(new Uint8Array([0xff, 0xd8, 0xff]))).toBeUndefined();
  });

  it("shows pictures from before they sat in the text at its end, once", () => {
    const n = restoreNote(ID, { text: "Goals\n", images: [{ id: ID2, type: "png" }] });
    expect(n?.text).toBe(`Goals\n![](img:${ID2})`);
    expect(restoreNote(ID, { text: n?.text, images: n?.images })?.text).toBe(n?.text);
  });

  it("keeps the pictures the text shows, in its order", () => {
    const a = { id: ID, type: "png" as const };
    const b = { id: ID2, type: "jpeg" as const };
    const known = new Map<string, NoteImage>([
      [ID, a],
      [ID2, b],
    ]);
    expect(imagesIn(`![](img:${ID2})\nx\n![](img:${ID})`, known)).toEqual([b, a]);
    expect(imagesIn("no pictures", known)).toEqual([]);
  });

  it("a note with only pictures isn't empty", () => {
    expect(isEmptyNote({ text: "  ", images: [] })).toBe(true);
    expect(isEmptyNote({ text: "", images: [{ id: ID, type: "png" }] })).toBe(false);
  });
});

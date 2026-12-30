import { readFile, writeFile } from "node:fs/promises";
import { renderCodeBlock } from "./render-code.mjs";
import { replaceIcons } from "./icons.mjs";

const ROOT = new URL("../", import.meta.url);

const SAMPLES = {
  basics: {
    title: "src/app.blood",
    lang: "blood",
    code: `namespace app

@derive(Copy)
pub struct Point { x: i64, y: i64 }

@derive(Copy)
pub enum Shape { Dot, Line { a: Point, b: Point } }

pub fn area(s: Shape) -> i64 {
    match s {
        Shape.Line { a, b } => (b.x - a.x) * (b.y - a.y),
        Shape.Dot => 0,
    }
}

pub fn checked(n: i64) -> i64 fails { std.Malformed } {
    if n < 0 { fail std.Malformed { at: 0 } }
    n
}

test "shapes" {
    let p = Point { x: 1, y: 2 }
    let s = Shape.Line { a: p, b: Point { x: 5, y: 6 } }
    let total = area(s)
    total = total + checked(2)?
    assert total == 18
    assert area(Shape.Dot) == 0
}`,
  },
  effects: {
    title: "src/page_size.blood",
    lang: "blood",
    code: `fn page_size() -> u64 needs { std.sys.Fs } {
    let text = std.sys.Fs.read_text("page_size.txt") ?? ""
    std.num.parse_u64(text.trim()) ?? 25
}

test "read the page size from a file" {
    provide { std.sys.MemFs } {
        std.sys.write_text("page_size.txt", "50\\n")?
        assert page_size() == 50
    }
}`,
  },
};

async function main() {
  let html = await readFile(new URL("src/design-system.html", ROOT), "utf8");

  for (const [key, sample] of Object.entries(SAMPLES)) {
    const block = await renderCodeBlock(sample);
    html = html.split(`{{codeblock:${key}}}`).join(block);
  }

  html = await replaceIcons(html);
  await writeFile(new URL("design-system.html", ROOT), html);
  console.log("built design-system.html");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

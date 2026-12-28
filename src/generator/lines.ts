/** Lines of Python text. A line that starts inside a string keeps its spaces, because they are part of the string. */

const INDENT = "    ";

/** For each line, true when it starts inside a string. */
function startsInString(lines: string[]): boolean[] {
  let quote = "";
  return lines.map((line) => {
    const inside = quote !== "";
    for (let i = 0; i < line.length; i++) {
      if (quote) {
        if (line[i] === "\\") i++;
        else if (line.startsWith(quote, i)) {
          i += quote.length - 1;
          quote = "";
        }
      } else if (line[i] === "#") break;
      else if (line[i] === '"' || line[i] === "'") {
        const mark = line[i] as string;
        quote = line.startsWith(mark.repeat(3), i) ? mark.repeat(3) : mark;
        i += quote.length - 1;
      }
    }
    // Only a backslash carries a string with one quote to the next line.
    if (quote.length === 1 && !/(^|[^\\])(\\\\)*\\$/.test(line)) quote = "";
    return inside;
  });
}

function mapLines(lines: string[], change: (line: string) => string): string[] {
  const inside = startsInString(lines);
  return lines.map((line, i) => (inside[i] ? line : change(line)));
}

export function indent(lines: string[]): string[] {
  return mapLines(lines, (line) => (line.trim() === "" ? "" : INDENT + line));
}

/** Takes the indent of a statement away. */
export function dedent(text: string, column: number): string {
  const space = new RegExp(`^ {${column}}`);
  return mapLines(text.split("\n"), (line) => line.replace(space, "")).join("\n");
}

export function tabsToSpaces(text: string): string {
  return mapLines(text.split("\n"), (line) => line.replace(/^\t+/, (tabs) => INDENT.repeat(tabs.length))).join("\n");
}

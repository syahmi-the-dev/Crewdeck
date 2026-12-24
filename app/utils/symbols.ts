// Go to symbol (code panel, Ctrl+Shift+O): the functions, methods, classes, types and Markdown headings of one file,
// found line by line with patterns for the common languages (JS/TS/Vue, PHP, Python, Go, Rust, C#/Java/Kotlin).
// No language server: a pattern can miss an unusual form or pick up a look-alike, which is fine for jumping around.
export interface CodeSymbol { name: string, kind: 'function' | 'method' | 'class' | 'type' | 'heading', line: number, depth: number }

const ID = '[A-Za-z_$][\\w$]*'
const RULES: { re: RegExp, kind: CodeSymbol['kind'] }[] = [
  // function foo(  ·  export default async function foo(  ·  PHP: public static function foo(
  { re: new RegExp(`^\\s*(?:export\\s+)?(?:default\\s+)?(?:(?:public|private|protected|static|final|abstract|async)\\s+)*function\\s*\\*?\\s*&?(${ID})`), kind: 'function' },
  // class / interface / trait / enum / struct
  { re: new RegExp(`^\\s*(?:export\\s+)?(?:default\\s+)?(?:(?:public|private|protected|internal|abstract|final|sealed|static|partial|data|pub(?:\\([^)]*\\))?)\\s+)*(?:class|trait|struct|record)\\s+(${ID})`), kind: 'class' },
  { re: new RegExp(`^\\s*(?:export\\s+)?(?:declare\\s+)?(?:(?:public|private|protected|internal|pub(?:\\([^)]*\\))?)\\s+)*(?:interface|type|enum)\\s+(${ID})`), kind: 'type' },
  // const foo = (…) =>  ·  const foo = async x =>  ·  const foo = function
  { re: new RegExp(`^\\s*(?:export\\s+)?(?:const|let|var)\\s+(${ID})\\s*(?::[^=]+)?=\\s*(?:async\\s*)?(?:function\\b|\\([^)]*\\)\\s*(?::[^=]+)?=>|${ID}\\s*=>|\\(\\s*$)`), kind: 'function' },
  // Python: def / async def / class
  { re: /^\s*(?:async\s+)?def\s+([A-Za-z_]\w*)/, kind: 'function' },
  { re: /^\s*class\s+([A-Za-z_]\w*)\s*[(:]/, kind: 'class' },
  // Go: func Foo(  ·  func (r *T) Foo(
  { re: /^func\s+(?:\([^)]*\)\s*)?([A-Za-z_]\w*)/, kind: 'function' },
  // Rust
  { re: /^\s*(?:pub(?:\([^)]*\))?\s+)?(?:const\s+)?(?:async\s+)?(?:unsafe\s+)?fn\s+([A-Za-z_]\w*)/, kind: 'function' },
  // C# / Java / Kotlin methods: modifiers, a return type, name(
  { re: /^\s*(?:(?:public|private|protected|internal|static|async|override|virtual|final|abstract|sealed|synchronized|suspend)\s+)+(?:[\w<>[\],.?]+\s+)?([A-Za-z_]\w*)\s*\(/, kind: 'method' },
  // JS/TS class or object methods: "  foo(a, b) {"  ·  "  async foo() {"  ·  "  get foo() {"
  { re: new RegExp(`^\\s+(?:(?:public|private|protected|static|async|readonly|override|get|set)\\s+)*\\*?(${ID})\\s*(?:<[^>]*>)?\\([^)]*\\)\\s*(?::\\s*[^={]+)?\\{\\s*$`), kind: 'method' },
  // TS: "  foo = async () => {" (class fields)
  { re: new RegExp(`^\\s+(?:(?:public|private|protected|static|readonly)\\s+)*(${ID})\\s*=\\s*(?:async\\s*)?\\([^)]*\\)\\s*(?::[^=]+)?=>`), kind: 'method' }
]
const NOT_NAMES = new Set(['if', 'for', 'while', 'switch', 'catch', 'return', 'function', 'else', 'do', 'try', 'with', 'new', 'await', 'typeof', 'sizeof', 'foreach', 'using', 'lock', 'when'])

export function findSymbols(text: string, fileName: string): CodeSymbol[] {
  const out: CodeSymbol[] = []
  const lines = text.split(/\r?\n/)
  if (/\.(?:md|mdx|markdown)$/i.test(fileName)) {
    let fence = false
    lines.forEach((l, i) => {
      if (/^\s*(?:```|~~~)[\w+-]*\s*$/.test(l)) fence = !fence
      const m = !fence && /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(l)
      if (m) out.push({ name: m[2]!, kind: 'heading', line: i + 1, depth: m[1]!.length - 1 })
    })
    return out
  }
  lines.forEach((l, i) => {
    if (l.length > 400 || /^\s*(?:\/\/|#(?!\[)|\*|\/\*|--)/.test(l)) return
    for (const r of RULES) {
      const m = r.re.exec(l)
      if (!m || NOT_NAMES.has(m[1]!.toLowerCase())) continue
      out.push({ name: m[1]!, kind: r.kind, line: i + 1, depth: Math.min(6, Math.floor((/^\s*/.exec(l)![0].replace(/\t/g, '  ').length) / 2)) })
      break
    }
  })
  return out
}

export const SYMBOL_ICON: Record<CodeSymbol['kind'], string> = {
  function: 'i-lucide-square-function', method: 'i-lucide-square-function', class: 'i-lucide-box', type: 'i-lucide-type', heading: 'i-lucide-heading'
}

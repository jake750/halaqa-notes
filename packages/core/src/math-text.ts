const SYMBOLS: Record<string, string> = {
  rightarrow: '→',
  to: '→',
  leftarrow: '←',
  leftrightarrow: '↔',
  rightleftharpoons: '⇌',
  Rightarrow: '⇒',
  Leftrightarrow: '⇔',
  times: '×',
  cdot: '·',
  div: '÷',
  pm: '±',
  le: '≤',
  leq: '≤',
  ge: '≥',
  geq: '≥',
  ne: '≠',
  neq: '≠',
  approx: '≈',
  sim: '~',
  equiv: '≡',
  propto: '∝',
  infty: '∞',
  sum: '∑',
  prod: '∏',
  int: '∫',
  partial: '∂',
  nabla: '∇',
  in: '∈',
  cup: '∪',
  cap: '∩',
  subset: '⊂',
  forall: '∀',
  exists: '∃',
  degree: '°',
  circ: '°',
  ldots: '…',
  dots: '…',
  cdots: '⋯',
  alpha: 'α',
  beta: 'β',
  gamma: 'γ',
  delta: 'δ',
  epsilon: 'ε',
  varepsilon: 'ε',
  zeta: 'ζ',
  eta: 'η',
  theta: 'θ',
  kappa: 'κ',
  lambda: 'λ',
  mu: 'μ',
  nu: 'ν',
  xi: 'ξ',
  pi: 'π',
  rho: 'ρ',
  sigma: 'σ',
  tau: 'τ',
  phi: 'φ',
  varphi: 'φ',
  chi: 'χ',
  psi: 'ψ',
  omega: 'ω',
  Gamma: 'Γ',
  Delta: 'Δ',
  Theta: 'Θ',
  Lambda: 'Λ',
  Pi: 'Π',
  Sigma: 'Σ',
  Phi: 'Φ',
  Psi: 'Ψ',
  Omega: 'Ω',
};

const UP: Record<string, string> = { '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹', '+': '⁺', '-': '⁻', n: 'ⁿ', i: 'ⁱ' };
const DOWN: Record<string, string> = { '0': '₀', '1': '₁', '2': '₂', '3': '₃', '4': '₄', '5': '₅', '6': '₆', '7': '₇', '8': '₈', '9': '₉', '+': '₊', '-': '₋' };

function shift(text: string, map: Record<string, string>, sign: string): string {
  const chars = [...text.trim()];
  if (chars.length > 0 && chars.every((c) => map[c])) return chars.map((c) => map[c]).join('');
  return chars.length > 1 ? `${sign}(${text.trim()})` : `${sign}${text.trim()}`;
}

const group = (s: string) => (/^[\p{L}\p{N}.²³₀-₉]+$/u.test(s.trim()) ? s.trim() : `(${s.trim()})`);

/**
 * A formula as a line of ordinary text: `\frac{a}{b}` becomes a/b and `\mathrm{H_2O}` becomes
 * H₂O. For places that can't draw maths (list previews, old versions, search results), where
 * the raw LaTeX reads like noise. Not a parser: what it doesn't know stays as its own name.
 */
export function latexToText(latex: string): string {
  let s = latex
    .replace(/\\(?:left|right|displaystyle|limits|,|;|:|!)(?![a-zA-Z])/g, ' ')
    .replace(/\\(?:quad|qquad)(?![a-zA-Z])|~|\\\\|&/g, ' ')
    .replace(/\\([%$#&_])/g, '$1');
  // Innermost braces first, until nothing changes.
  for (let i = 0; i < 12; i++) {
    const next = s
      .replace(/\^\{([^{}]*)\}/g, (_, x: string) => shift(x, UP, '^'))
      .replace(/_\{([^{}]*)\}/g, (_, x: string) => shift(x, DOWN, '_'))
      .replace(/\\[dt]?frac\{([^{}]*)\}\{([^{}]*)\}/g, (_, a: string, b: string) => `${group(a)}/${group(b)}`)
      .replace(/\\sqrt\{([^{}]*)\}/g, (_, x: string) => `√${group(x)}`)
      .replace(/\\(?:mathrm|mathbf|mathit|mathsf|text|textbf|operatorname|vec|bar|hat|overline|boxed)\{([^{}]*)\}/g, '$1');
    if (next === s) break;
    s = next;
  }
  return s
    .replace(/\^([0-9n+-])/g, (_, x: string) => UP[x] ?? `^${x}`)
    .replace(/_([0-9+-])/g, (_, x: string) => DOWN[x] ?? `_${x}`)
    .replace(/\\([a-zA-Z]+)/g, (_, name: string) => SYMBOLS[name] ?? name)
    .replace(/[{}\\]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Groups the digits so that they are easier to read and type: 3+3, 3+4 or 4+4. */
export function groupDigits(code: string): string {
  const half = Math.floor(code.length / 2);
  return `${code.slice(0, half)} ${code.slice(half)}`;
}

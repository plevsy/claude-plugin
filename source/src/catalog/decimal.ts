// Exact decimals for money: an integer mantissa and a scale (value =
// mantissa × 10^-scale). Never a JavaScript number, whose binary fractions
// cannot hold 0.1 and whose integers stop being exact at 2^53. The hub's
// engine is shopspring/decimal, which is exact in the same way; prices are
// multiplied and summed here exactly, and rounded only to be printed.

export class Decimal {
  private constructor(
    readonly mantissa: bigint,
    readonly scale: number,
  ) {}

  static readonly ZERO = new Decimal(0n, 0)

  static of(n: bigint | number): Decimal {
    if (typeof n === 'number' && !Number.isSafeInteger(n)) throw new RangeError(`${n} is not a safe integer`)
    return new Decimal(BigInt(n), 0)
  }

  /** Parses a decimal string as shopspring/decimal does: digits, a point, an exponent. */
  static parse(text: string): Decimal {
    const m = /^([+-]?)(\d*)(?:\.(\d*))?(?:[eE]([+-]?\d+))?$/.exec(text)
    if (!m || (m[2] === '' && (m[3] ?? '') === '')) throw new SyntaxError(`${JSON.stringify(text)} is not a decimal`)
    const [, sign, whole, frac = '', exp = '0'] = m
    let mantissa = BigInt((whole || '0') + frac)
    if (sign === '-') mantissa = -mantissa
    let scale = frac.length - Number(exp)
    if (scale < 0) {
      mantissa *= 10n ** BigInt(-scale)
      scale = 0
    }
    return new Decimal(mantissa, scale)
  }

  isNegative(): boolean {
    return this.mantissa < 0n
  }

  isZero(): boolean {
    return this.mantissa === 0n
  }

  private at(scale: number): bigint {
    return this.mantissa * 10n ** BigInt(scale - this.scale)
  }

  add(o: Decimal): Decimal {
    const s = Math.max(this.scale, o.scale)
    return new Decimal(this.at(s) + o.at(s), s)
  }

  mul(o: Decimal): Decimal {
    return new Decimal(this.mantissa * o.mantissa, this.scale + o.scale)
  }

  /** Multiplies by 10^n: shift(-6) turns a per-million rate into a per-token one. */
  shift(n: number): Decimal {
    if (n <= 0) return new Decimal(this.mantissa, this.scale - n)
    const s = this.scale - n
    return s >= 0 ? new Decimal(this.mantissa, s) : new Decimal(this.mantissa * 10n ** BigInt(-s), 0)
  }

  compare(o: Decimal): number {
    const s = Math.max(this.scale, o.scale)
    const a = this.at(s)
    const b = o.at(s)
    return a < b ? -1 : a > b ? 1 : 0
  }

  equals(o: Decimal): boolean {
    return this.compare(o) === 0
  }

  /** The exact value with no trailing zeros, as shopspring's String() writes it. */
  toString(): string {
    let m = this.mantissa
    let s = this.scale
    while (s > 0 && m % 10n === 0n) {
      m /= 10n
      s--
    }
    const neg = m < 0n
    let digits = (neg ? -m : m).toString()
    if (s > 0) {
      digits = digits.padStart(s + 1, '0')
      digits = `${digits.slice(0, -s)}.${digits.slice(-s)}`
    }
    return neg ? `-${digits}` : digits
  }

  /** Rounded half away from zero to `places` decimals, for printing only. */
  toFixed(places: number): string {
    if (this.scale <= places) {
      const m = this.at(places)
      return new Decimal(m, places).padded(places)
    }
    const div = 10n ** BigInt(this.scale - places)
    const neg = this.mantissa < 0n
    const abs = neg ? -this.mantissa : this.mantissa
    let q = abs / div
    if ((abs % div) * 2n >= div) q++
    return new Decimal(neg ? -q : q, places).padded(places)
  }

  private padded(places: number): string {
    const neg = this.mantissa < 0n
    let digits = (neg ? -this.mantissa : this.mantissa).toString()
    if (places > 0) {
      digits = digits.padStart(places + 1, '0')
      digits = `${digits.slice(0, -places)}.${digits.slice(-places)}`
    }
    return neg ? `-${digits}` : digits
  }
}

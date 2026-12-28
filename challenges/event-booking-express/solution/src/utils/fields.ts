import { ValidationError } from '../errors';

interface NumberRules {
  min: number;
  max?: number;
  /** The value of a missing or empty field. Without one, the field is required. */
  fallback?: number;
}

const TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,6})?)?(Z|[+-]\d{2}:\d{2})?$/;

/**
 * Reads the fields of a request body or query. It collects what is wrong with
 * each field, so that one answer can list everything: read the fields first,
 * then call `check`, and use the values only after that.
 */
export class Fields {
  private readonly input: Record<string, unknown>;
  private readonly problems: Record<string, string[]> = {};

  constructor(input: unknown) {
    this.input = typeof input === 'object' && input !== null ? (input as Record<string, unknown>) : {};
  }

  text(name: string, maxLength: number): string {
    const value = this.required(name);
    if (value === undefined) return '';
    if (typeof value !== 'string') return this.refuse(name, 'Not a valid string.', '');
    const text = value.trim();
    if (text === '') return this.refuse(name, 'This field may not be blank.', '');
    if (text.length > maxLength) {
      return this.refuse(name, `Ensure this field has no more than ${maxLength} characters.`, '');
    }
    return text;
  }

  wholeNumber(name: string, { min, max = Infinity, fallback }: NumberRules): number {
    if (fallback !== undefined && (this.input[name] ?? '') === '') return fallback;
    const value = this.required(name);
    if (value === undefined) return NaN;
    const n = typeof value === 'string' && /^\s*[+-]?\d+\s*$/.test(value) ? Number(value) : value;
    if (typeof n !== 'number' || !Number.isSafeInteger(n)) return this.refuse(name, 'A valid integer is required.', NaN);
    if (n < min) return this.refuse(name, `Ensure this value is greater than or equal to ${min}.`, NaN);
    if (n > max) return this.refuse(name, `Ensure this value is less than or equal to ${max}.`, NaN);
    return n;
  }

  /** A time after `now`, in milliseconds since the epoch. Without an offset it is in UTC. */
  futureTime(name: string, now: number): number {
    const value = this.required(name);
    if (value === undefined) return NaN;
    const match = typeof value === 'string' ? TIME.exec(value) : null;
    const time = match ? Date.parse(match[3] ? match[0] : `${match[0]}Z`) : NaN;
    if (Number.isNaN(time)) {
      const format = 'YYYY-MM-DDThh:mm[:ss[.uuuuuu]][+HH:MM|-HH:MM|Z]';
      return this.refuse(name, `Datetime has wrong format. Use one of these formats instead: ${format}.`, NaN);
    }
    return time > now ? time : this.refuse(name, 'must be in the future', NaN);
  }

  /** True or false, and false when the field is missing. */
  flag(name: string): boolean {
    const value = String(this.input[name] ?? false).toLowerCase();
    if (['true', '1'].includes(value)) return true;
    if (['false', '0'].includes(value)) return false;
    return this.refuse(name, 'Must be a valid boolean.', false);
  }

  /** Refuses the request if anything was wrong with the fields read so far. */
  check(): void {
    if (Object.keys(this.problems).length > 0) throw new ValidationError(this.problems);
  }

  private required(name: string): unknown {
    const value = this.input[name];
    if (value === undefined) this.refuse(name, 'This field is required.', undefined);
    if (value === null) this.refuse(name, 'This field may not be null.', undefined);
    return value ?? undefined;
  }

  private refuse<T>(name: string, message: string, value: T): T {
    this.problems[name] = [message];
    return value;
  }
}

/**
 * Minimal RFC 8941 (Structured Field Values) parser: just enough for
 * HTTP Message Signatures (RFC 9421) headers used by Web Bot Auth:
 *   Signature-Input: sig1=("@authority" "signature-agent";key="sig1");created=1;keyid="x";tag="web-bot-auth"
 *   Signature:       sig1=:base64:
 *   Signature-Agent: sig1="https://signer.example"
 *
 * Web APIs only, so it runs in Next.js proxy, Vercel Edge, or a Cloudflare Worker.
 */

export type BareItem = string | number | boolean | Uint8Array | { token: string };
export type Params = Record<string, BareItem>;
export interface Item {
  value: BareItem;
  params: Params;
}
export interface InnerList {
  items: Item[];
  params: Params;
}
export type Member = Item | InnerList;

export interface DictEntry {
  member: Member;
  /** Raw text of this member's value (used to rebuild @signature-params exactly). */
  raw: string;
}

class Parser {
  i = 0;
  constructor(public s: string) {}
  peek() {
    return this.s[this.i];
  }
  eof() {
    return this.i >= this.s.length;
  }
  skipSP() {
    while (this.s[this.i] === " ") this.i++;
  }
  skipOWS() {
    while (this.s[this.i] === " " || this.s[this.i] === "\t") this.i++;
  }
  fail(msg: string): never {
    throw new Error(`sfv: ${msg} at ${this.i}`);
  }

  key(): string {
    const m = /^[a-z*][a-z0-9_\-.*]*/.exec(this.s.slice(this.i));
    if (!m) this.fail("expected key");
    this.i += m[0].length;
    return m[0];
  }

  bareItem(): BareItem {
    const c = this.peek();
    if (c === '"') return this.string();
    if (c === ":") return this.bytes();
    if (c === "?") {
      this.i++;
      const b = this.s[this.i++];
      if (b !== "0" && b !== "1") this.fail("bad boolean");
      return b === "1";
    }
    if (c === "-" || (c >= "0" && c <= "9")) return this.number();
    if (c && /[A-Za-z*]/.test(c)) return this.token();
    this.fail("unexpected char");
  }

  string(): string {
    this.i++; // opening quote
    let out = "";
    while (!this.eof()) {
      const c = this.s[this.i++];
      if (c === "\\") {
        const n = this.s[this.i++];
        if (n !== '"' && n !== "\\") this.fail("bad escape");
        out += n;
      } else if (c === '"') {
        return out;
      } else {
        out += c;
      }
    }
    this.fail("unterminated string");
  }

  bytes(): Uint8Array {
    this.i++;
    const end = this.s.indexOf(":", this.i);
    if (end < 0) this.fail("unterminated byte sequence");
    const b64 = this.s.slice(this.i, end);
    this.i = end + 1;
    return b64ToBytes(b64);
  }

  number(): number {
    const m = /^-?\d+(\.\d+)?/.exec(this.s.slice(this.i));
    if (!m) this.fail("bad number");
    this.i += m[0].length;
    return Number(m[0]);
  }

  token(): { token: string } {
    const m = /^[A-Za-z*][A-Za-z0-9!#$%&'*+\-.^_`|~:/]*/.exec(this.s.slice(this.i));
    if (!m) this.fail("bad token");
    this.i += m[0].length;
    return { token: m[0] };
  }

  params(): Params {
    const p: Params = {};
    while (this.peek() === ";") {
      this.i++;
      this.skipSP();
      const k = this.key();
      let v: BareItem = true;
      if (this.peek() === "=") {
        this.i++;
        v = this.bareItem();
      }
      p[k] = v;
    }
    return p;
  }

  item(): Item {
    const value = this.bareItem();
    return { value, params: this.params() };
  }

  innerList(): InnerList {
    this.i++; // (
    const items: Item[] = [];
    while (!this.eof()) {
      this.skipSP();
      if (this.peek() === ")") {
        this.i++;
        return { items, params: this.params() };
      }
      items.push(this.item());
      const c = this.peek();
      if (c !== " " && c !== ")") this.fail("bad inner list");
    }
    this.fail("unterminated inner list");
  }

  member(): Member {
    return this.peek() === "(" ? this.innerList() : this.item();
  }

  dictionary(): Map<string, DictEntry> {
    const out = new Map<string, DictEntry>();
    this.skipSP();
    while (!this.eof()) {
      const k = this.key();
      let entry: DictEntry;
      if (this.peek() === "=") {
        this.i++;
        const start = this.i;
        const member = this.member();
        entry = { member, raw: this.s.slice(start, this.i) };
      } else {
        const start = this.i;
        const params = this.params();
        entry = { member: { value: true, params }, raw: "?1" + this.s.slice(start, this.i) };
      }
      out.set(k, entry);
      this.skipOWS();
      if (this.eof()) break;
      if (this.peek() !== ",") this.fail("expected comma");
      this.i++;
      this.skipOWS();
      if (this.eof()) this.fail("trailing comma");
    }
    return out;
  }
}

export function parseDictionary(header: string): Map<string, DictEntry> {
  return new Parser(header.trim()).dictionary();
}

export function isInnerList(m: Member): m is InnerList {
  return (m as InnerList).items !== undefined;
}

/** Serialize a bare item the way RFC 8941 requires (used for component identifiers). */
export function serializeBareItem(v: BareItem): string {
  if (typeof v === "string") return `"${v.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
  if (typeof v === "number") return String(v);
  if (typeof v === "boolean") return v ? "?1" : "?0";
  if (v instanceof Uint8Array) return `:${bytesToB64(v)}:`;
  return v.token;
}

export function serializeParams(p: Params): string {
  return Object.entries(p)
    .map(([k, v]) => (v === true ? `;${k}` : `;${k}=${serializeBareItem(v)}`))
    .join("");
}

export function b64ToBytes(b64: string): Uint8Array {
  const norm = b64.replace(/-/g, "+").replace(/_/g, "/");
  const padded = norm + "===".slice((norm.length + 3) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function bytesToB64(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

export function bytesToB64url(bytes: Uint8Array): string {
  return bytesToB64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

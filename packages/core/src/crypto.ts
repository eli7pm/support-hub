import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes, timingSafeEqual } from "node:crypto";

export class Vault {
  #secret: string;
  #owner: string;

  constructor(secret: string, owner = "core") {
    if (secret.length < 32) throw new Error("The hub secret needs at least 32 characters.");
    this.#secret = secret;
    this.#owner = owner;
  }

  #key(use: string): Buffer {
    return Buffer.from(hkdfSync("sha256", this.#secret, "support-hub", `${this.#owner}:${use}`, 32));
  }

  encrypt(text: string): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", this.#key("encrypt"), iv);
    const data = Buffer.concat([cipher.update(text, "utf8"), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), data]).toString("base64url");
  }

  decrypt(value: string): string {
    const raw = Buffer.from(value, "base64url");
    const decipher = createDecipheriv("aes-256-gcm", this.#key("encrypt"), raw.subarray(0, 12), { authTagLength: 16 });
    decipher.setAuthTag(raw.subarray(12, 28));
    return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString("utf8");
  }

  // Each token is signed with a key for its purpose, so one kind can't be used as another.
  sign(purpose: string, data: Record<string, unknown>, seconds: number): string {
    const body = Buffer.from(JSON.stringify({ ...data, exp: Math.floor(Date.now() / 1000) + seconds })).toString("base64url");
    return `${body}.${this.#mac(purpose, body)}`;
  }

  verify<T = Record<string, any>>(purpose: string, token: string | undefined): T | undefined {
    const [body, mac, extra] = (token ?? "").split(".");
    if (!body || !mac || extra !== undefined) return undefined;
    const expected = Buffer.from(this.#mac(purpose, body));
    const actual = Buffer.from(mac);
    if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return undefined;
    const data = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    return data.exp > Date.now() / 1000 ? data : undefined;
  }

  #mac(purpose: string, body: string): string {
    return createHmac("sha256", this.#key(`sign:${purpose}`)).update(body).digest("base64url");
  }
}
